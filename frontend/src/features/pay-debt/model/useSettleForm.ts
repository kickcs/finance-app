import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import type { Category } from '@/entities/category';
import { defaultExcessCategoryId, type DebtDirection } from '@/entities/debt';
import type { SettlePartSubmit } from './useSettleDebts';

/** Поля шторки расчёта: сумма, переплата и отработка. */
export function useSettleForm(options: {
  /** Остаток долгов выбранной валюты. */
  total: MaybeRefOrGetter<number>;
  direction: MaybeRefOrGetter<DebtDirection>;
  excessCategories: MaybeRefOrGetter<Category[]>;
  byWork: MaybeRefOrGetter<boolean>;
}) {
  const paymentAmount = ref(0);
  const workNote = ref('');
  /** Категория работы: с ней отработка попадает в аналитику, без неё — только отметка. */
  const workCategoryId = ref<string | null>(null);

  // Вычисляется, а не хранится: категории пользователя приходят асинхронно.
  const excessCategoryId = computed(() =>
    defaultExcessCategoryId(toValue(options.direction), toValue(options.excessCategories)),
  );
  const isOverpayment = computed(() => paymentAmount.value > toValue(options.total));

  // Лишний труд, в отличие от лишних денег, записать некуда — подрезаем сумму сразу.
  watch([() => toValue(options.byWork), isOverpayment], ([byWork, over]) => {
    if (byWork && over) paymentAmount.value = toValue(options.total);
  });

  /** Пустая форма или черновик неудавшейся записи. */
  function fill(draft?: SettlePartSubmit | null) {
    paymentAmount.value = draft?.payment_amount ?? 0;
    workNote.value = draft?.work_note ?? '';
    workCategoryId.value = draft?.work_category_id ?? null;
  }

  return { paymentAmount, workNote, workCategoryId, excessCategoryId, isOverpayment, fill };
}
