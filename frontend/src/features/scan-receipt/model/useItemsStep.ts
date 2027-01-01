import { ref, computed } from 'vue';
import { useHaptics } from '@/shared/lib/haptics';
import { splitEvenly } from '@/features/split-expense/model/shares';
import { roundAmount } from '@/shared/lib/format/currency';
import {
  calcLineTotal,
  calcSplitAmounts,
  calcTotalsWithCharges,
  getTotalChargesAmount,
} from './calcLineTotal';
import { uid } from './uid';
import type { ReceiptItem, ReceiptCharge, AmountReceiptCharge } from './types';

export type NewChargeInput =
  | { label: string; type: 'percent'; percent: number }
  | { label: string; type: 'amount'; amount: number };

/** Сумма и валюта банковской операции, к которой сканируется чек (Telegram-импорт). */
export interface ExpectedOperation {
  amount: number;
  currency: string;
}

/** Позиции не сошлись с итогом, напечатанным в чеке. */
export interface TotalMismatch {
  diff: number;
  /** Позиции и сборы пользователя, без автоматического «Сбора по операции». */
  itemsTotal: number;
  /** Разницу уже закрыл «Сбор по операции». */
  coveredByGap: boolean;
}

/**
 * Id строки «Сбор по операции». Константа, а не uid(): при ручной правке строка
 * копируется в userCharges с тем же id, иначе `:key` в списке сменится, Vue
 * пересоздаст строку и поле ввода потеряет фокус на первом же символе.
 */
export const GAP_CHARGE_ID = 'op-gap';

export const GAP_CHARGE_LABEL = 'Сбор по операции';

/** Максимум строк при «разложить по 1 шт» — защита от случайного qty=100. */
const MAX_EXPLODE_LINES = 10;

/**
 * Можно ли разложить позицию по 1 шт на строку: целое qty в диапазоне
 * [2, MAX_EXPLODE_LINES]. Единый источник правды — используется и моделью
 * (explodeItem), и UI (кнопка в SplitItemSheet), чтобы правило не разъезжалось.
 */
export function canExplodeItem(item: Pick<ReceiptItem, 'qty'>): boolean {
  return Number.isInteger(item.qty) && item.qty >= 2 && item.qty <= MAX_EXPLODE_LINES;
}

/** Можно ли разделить на две строки: в каждой должно остаться хотя бы 0.01. */
export function canSplitItem(item: Pick<ReceiptItem, 'qty'>): boolean {
  return item.qty >= 0.02;
}

/** Строка, в которую ещё ничего не вписали. */
export function isBlankItem(item: ReceiptItem): boolean {
  return !item.name.trim() && item.unitPrice === 0 && !item.ocrTotalPrice;
}

export function useItemsStep(expectedOp: () => ExpectedOperation | null = () => null) {
  const { trigger } = useHaptics();

  const items = ref<ReceiptItem[]>([]);
  const currency = ref('UZS');
  const storeName = ref<string | null>(null);

  // Сборы, которые завёл пользователь. Наружу отдаётся `charges` — они же плюс
  // живой «Сбор по операции».
  const userCharges = ref<ReceiptCharge[]>([]);
  /** Пользователь тронул авто-сбор руками — больше не пересчитываем его сами. */
  const gapDismissed = ref(false);

  // Итог чека из OCR — источник правды для сверки «позиции vs чек»
  const ocrTotalAmount = ref<number | null>(null);
  const mismatchDismissed = ref(false);

  // Computed
  const subtotal = computed(() =>
    roundAmount(
      items.value.reduce((sum, item) => sum + calcLineTotal(item), 0),
      currency.value,
    ),
  );

  const userChargesAmount = computed(() =>
    getTotalChargesAmount(subtotal.value, userCharges.value, currency.value),
  );

  /**
   * Разница между списанием банка и тем, что объяснил чек. Живой остаток: правка
   * позиций пересчитывает его, поэтому итог чека всегда равен сумме операции.
   * Обратно в userCharges не пишем — иначе «поправил пользователь» и «поправил
   * пересчёт» стали бы неразличимы.
   */
  const gapCharge = computed<AmountReceiptCharge | null>(() => {
    if (gapDismissed.value) return null;
    const op = expectedOp();
    if (!op || op.amount <= 0 || op.currency !== currency.value) return null;
    // Без позиций сбор был бы равен всей сумме операции
    if (subtotal.value <= 0) return null;
    const gap = roundAmount(op.amount - subtotal.value - userChargesAmount.value, currency.value);
    if (gap <= 0) return null;
    return {
      id: GAP_CHARGE_ID,
      label: GAP_CHARGE_LABEL,
      type: 'amount',
      amount: gap,
      enabled: true,
    };
  });

  const charges = computed<ReceiptCharge[]>(() =>
    gapCharge.value ? [...userCharges.value, gapCharge.value] : userCharges.value,
  );

  /**
   * Id строки, которую сейчас считает приложение (для пометки «авто»). Не сам
   * GAP_CHARGE_ID: замороженная строка носит тот же id, но пересчёт ей уже не
   * положен — иначе пометка врала бы ровно после ручной правки.
   */
  const autoChargeId = computed(() => gapCharge.value?.id ?? null);

  const chargesAmount = computed(() =>
    getTotalChargesAmount(subtotal.value, charges.value, currency.value),
  );

  const totalAmount = computed(() =>
    roundAmount(subtotal.value + chargesAmount.value, currency.value),
  );

  // Расхождение суммы позиций+сборов с итогом чека (>1% — предупреждаем).
  // Считается без сбора по операции: он закрыл бы собой и нераспознанную позицию.
  const totalMismatch = computed<TotalMismatch | null>(() => {
    if (mismatchDismissed.value) return null;
    const ocr = ocrTotalAmount.value;
    if (!ocr || ocr <= 0 || items.value.length === 0) return null;
    const matches = (total: number) => Math.abs(ocr - total) / ocr <= 0.01;
    const itemsTotal = subtotal.value + userChargesAmount.value;
    if (matches(itemsTotal)) return null;
    return {
      diff: roundAmount(ocr - itemsTotal, currency.value),
      itemsTotal,
      coveredByGap: gapCharge.value !== null && matches(totalAmount.value),
    };
  });

  // Новый чек — обе «я это уже видел» отметки сбрасываются: и скрытая плашка
  // сверки, и отказ от авто-сбора. Замороженную строку сбора тоже убираем: она
  // носит тот же id, что и ожившый авто-сбор, и осталась бы дублем в списке.
  // Восстановление черновика ставит gapDismissed и userCharges после этого
  // вызова, поэтому сохранённый выбор не затирается.
  function setOcrTotalAmount(value: number | null) {
    ocrTotalAmount.value = value && value > 0 ? value : null;
    mismatchDismissed.value = false;
    gapDismissed.value = false;
    userCharges.value = userCharges.value.filter((c) => c.id !== GAP_CHARGE_ID);
  }

  function dismissMismatch() {
    mismatchDismissed.value = true;
  }

  // Добавляет недостающую разницу строкой «Прочее». Процентные сборы считаются
  // от subtotal, поэтому цена строки корректируется на (1 + P), чтобы итог
  // сошёлся с чеком, а не перелетел его.
  function addDiffAsItem() {
    const mismatch = totalMismatch.value;
    if (!mismatch || mismatch.diff <= 0) return;
    const percentFactor =
      charges.value
        .filter((c) => c.enabled && c.type === 'percent')
        .reduce((sum, c) => sum + (c.type === 'percent' ? c.percent : 0), 0) / 100;
    const unitPrice = Math.round((mismatch.diff / (1 + percentFactor)) * 100) / 100;
    items.value.push({
      id: uid(),
      name: 'Прочее',
      qty: 1,
      unitPrice,
      ocrTotalPrice: null,
      assignedParticipantIds: [],
    });
    trigger('selection');
  }

  const totalsWithCharges = computed(() =>
    calcTotalsWithCharges(items.value, chargesAmount.value, currency.value),
  );

  // Per-item charge-inclusive price (proportionally distributed) — used by submit/split
  function getItemWithChargesTotal(item: ReceiptItem): number {
    return totalsWithCharges.value.get(item.id) ?? calcLineTotal(item);
  }

  // Item editing
  function updateItem(id: string, updates: Partial<ReceiptItem>) {
    const idx = items.value.findIndex((i) => i.id === id);
    if (idx !== -1) {
      // Clear OCR total when user manually edits qty or price — recalculate from qty × unitPrice
      if ('qty' in updates || 'unitPrice' in updates) {
        updates.ocrTotalPrice = null;
      }
      items.value[idx] = { ...items.value[idx], ...updates };
    }
  }

  /** Возвращает снапшот для undo (полоса «Вернуть» в useRemovedItems). */
  function deleteItem(id: string): { item: ReceiptItem; index: number } | null {
    const index = items.value.findIndex((i) => i.id === id);
    if (index === -1) return null;
    const [item] = items.value.splice(index, 1);
    trigger('warning');
    return { item, index };
  }

  function restoreItem(item: ReceiptItem, index: number) {
    const at = Math.min(Math.max(index, 0), items.value.length);
    items.value.splice(at, 0, item);
    trigger('selection');
  }

  function addItem(): string {
    const id = uid();
    items.value.push({
      id,
      name: '',
      qty: 1,
      unitPrice: 0,
      ocrTotalPrice: null,
      assignedParticipantIds: [],
    });
    trigger('selection');
    return id;
  }

  function splitItem(id: string, firstQty: number) {
    const idx = items.value.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const original = items.value[idx];
    const secondQty = original.qty - firstQty;
    if (firstQty <= 0 || secondQty <= 0) return;

    const [firstTotal, secondTotal] = calcSplitAmounts(original, firstQty, currency.value);

    const item1: ReceiptItem = {
      id: uid(),
      name: `${original.name} (1/2)`,
      qty: firstQty,
      unitPrice: original.unitPrice,
      ocrTotalPrice: original.ocrTotalPrice ? firstTotal : null,
      assignedParticipantIds: [],
    };

    const item2: ReceiptItem = {
      id: uid(),
      name: `${original.name} (2/2)`,
      qty: secondQty,
      unitPrice: original.unitPrice,
      ocrTotalPrice: original.ocrTotalPrice ? secondTotal : null,
      assignedParticipantIds: [],
    };

    items.value.splice(idx, 1, item1, item2);
    trigger('success');
  }

  // qty N → N строк по 1 шт: остаток ocrTotalPrice достаётся последней строке
  function explodeItem(id: string) {
    const idx = items.value.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const original = items.value[idx];
    const qty = original.qty;
    if (!canExplodeItem(original)) return;

    const ocrShares =
      original.ocrTotalPrice === null
        ? null
        : splitEvenly(original.ocrTotalPrice, qty, currency.value);
    const lines: ReceiptItem[] = Array.from({ length: qty }, (_, i) => ({
      id: uid(),
      name: `${original.name} (${i + 1}/${qty})`,
      qty: 1,
      unitPrice: original.unitPrice,
      ocrTotalPrice: ocrShares?.[i] ?? null,
      assignedParticipantIds: [],
    }));
    items.value.splice(idx, 1, ...lines);
    trigger('success');
  }

  function addCharge(input: NewChargeInput) {
    userCharges.value.push({ id: uid(), enabled: true, ...input });
    trigger('selection');
  }

  /** Замораживает авто-сбор обычной строкой — с тем же id, чтобы не дёрнулся `:key`. */
  function materializeGapCharge(patch: { amount?: number; enabled?: boolean }) {
    const gap = gapCharge.value;
    if (!gap) return;
    userCharges.value.push({ ...gap, ...patch });
    gapDismissed.value = true;
  }

  function removeCharge(id: string) {
    if (id === GAP_CHARGE_ID) gapDismissed.value = true;
    userCharges.value = userCharges.value.filter((c) => c.id !== id);
    trigger('warning');
  }

  function toggleCharge(id: string) {
    const charge = userCharges.value.find((c) => c.id === id);
    if (charge) {
      charge.enabled = !charge.enabled;
      trigger('selection');
      return;
    }
    if (id === GAP_CHARGE_ID) {
      materializeGapCharge({ enabled: false });
      trigger('selection');
    }
  }

  function updateChargePercent(id: string, percent: number) {
    const charge = userCharges.value.find((c) => c.id === id);
    if (charge && charge.type === 'percent') {
      charge.percent = percent;
    }
  }

  function updateChargeAmount(id: string, amount: number) {
    const charge = userCharges.value.find((c) => c.id === id);
    if (charge && charge.type === 'amount') {
      charge.amount = amount;
      return;
    }
    if (id === GAP_CHARGE_ID) {
      materializeGapCharge({ amount });
    }
  }

  return {
    items,
    currency,
    storeName,
    charges,
    autoChargeId,
    /** Только пользовательские сборы — это они уезжают в черновик, без авто-сбора. */
    userCharges,
    gapDismissed,
    subtotal,
    chargesAmount,
    totalAmount,
    ocrTotalAmount,
    totalMismatch,
    setOcrTotalAmount,
    dismissMismatch,
    addDiffAsItem,
    getItemWithChargesTotal,
    updateItem,
    deleteItem,
    restoreItem,
    addItem,
    splitItem,
    explodeItem,
    addCharge,
    removeCharge,
    toggleCharge,
    updateChargePercent,
    updateChargeAmount,
  };
}
