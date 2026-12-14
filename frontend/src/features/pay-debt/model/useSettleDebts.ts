import { ref } from 'vue';
import {
  applyDebtUpdate,
  debtQueryKeys,
  debtsApi,
  getDebtTitle,
  type CloseAllInput,
  type CloseAllResult,
  type Debt,
} from '@/entities/debt';
import { queryClient } from '@/shared/api/queryClient';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { getServerErrorMessage } from '@/shared/api/http';
import { formatCurrency, MASKED_AMOUNT } from '@/shared/lib/format/currency';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { useHaptics } from '@/shared/lib/haptics';
import { useToast } from '@/shared/ui';

/** Сколько живёт тост с «Отменить»: дольше обычного, чтобы успеть передумать. */
const UNDO_WINDOW_MS = 6000;

export interface SettlePartSubmit {
  amount: number;
  accountId: string;
  /** Обязательна, если сумма больше остатка (кроме отработки). */
  excessCategoryId?: string;
  settleWithWork?: boolean;
  workNote?: string;
  workCategoryId?: string;
}

/** Суммы по валютам одной строкой: у человека бывают долги в разных валютах. */
export function formatSettledAmounts(
  amounts: ReadonlyMap<string, number>,
  hidden: boolean,
): string {
  if (hidden) return MASKED_AMOUNT;
  const single = amounts.size === 1;
  return [...amounts]
    .map(([currency, amount]) => formatCurrency(amount, currency, { showSymbol: !single }))
    .join(' + ');
}

function remainingByCurrency(debts: Debt[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const debt of debts) {
    const currency = debt.currency || DEFAULT_CURRENCY;
    map.set(currency, (map.get(currency) ?? 0) + debt.remaining_amount);
  }
  return map;
}

/**
 * Расчёты по долгам одной стороны человека: «вернул всё», «вернул часть», «простить»,
 * «отработал». Все идут через `close-all` — один расчёт с общим `settlement_id`, поэтому
 * «Отменить» в тосте снимает его целиком, сколько бы долгов он ни задел.
 */
export function useSettleDebts(userId: () => string | null) {
  const { toast } = useToast();
  const { trigger } = useHaptics();
  const isSettling = ref(false);

  async function undo(settlementId: string) {
    const uid = userId();
    try {
      await debtsApi.reverseSettlement(settlementId);
      trigger('success');
      toast({ title: 'Отменили', variant: 'success' });
    } catch (e) {
      toast({
        title: 'Не удалось отменить',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
    } finally {
      if (uid) await invalidateDebtRelated(queryClient, uid).catch(() => {});
    }
  }

  async function run(
    input: CloseAllInput,
    describe: (result: CloseAllResult) => string,
  ): Promise<CloseAllResult | null> {
    const uid = userId();
    if (!uid || isSettling.value) return null;
    isSettling.value = true;
    try {
      // Летящий ответ списка, посланный до расчёта, не должен лечь поверх новых остатков.
      await queryClient.cancelQueries({ queryKey: debtQueryKeys.all });
      const result = await debtsApi.closeAll(input);
      // Кэш правится одним шагом по ответу: правка до ответа мигала пустым экраном.
      for (const debt of result.debts) applyDebtUpdate(queryClient, debt.id, debt);
      invalidateDebtRelated(queryClient, uid).catch(() => {});

      trigger('success');
      toast({
        title: describe(result),
        variant: 'undo',
        duration: UNDO_WINDOW_MS,
        action: { label: 'Отменить', onClick: () => void undo(result.settlement_id) },
      });
      return result;
    } catch (e) {
      toast({
        title: 'Не удалось записать',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      // Ответ мог оборваться уже после записи — состояние спрашиваем у сервера.
      await invalidateDebtRelated(queryClient, uid).catch(() => {});
      return null;
    } finally {
      isSettling.value = false;
    }
  }

  const isHidden = (debts: Debt[]) => debts.some((d) => d.is_private);
  const closedOnly = (result: CloseAllResult) => result.debts.filter((d) => d.is_closed);

  /** Весь остаток каждого долга; разные валюты сервер гасит «каждый целиком». */
  function payAll(debts: Debt[], accountId: string, accountName: string) {
    const amounts = formatSettledAmounts(remainingByCurrency(debts), isHidden(debts));
    const where = debts[0]?.debt_type === 'taken' ? 'со счёта' : 'на';
    const head = debts.length === 1 ? 'Долг закрыт' : 'Долги закрыты';
    return run(
      { debt_ids: debts.map((d) => d.id), account_id: accountId },
      () => `${head}, ${amounts} ${where} «${accountName}»`,
    );
  }

  /** Часть суммы, старые долги первыми; переплата — доходом или расходом, отработка — без счёта. */
  function payPart(debts: Debt[], submit: SettlePartSubmit) {
    const currency = debts[0]?.currency || DEFAULT_CURRENCY;
    const amountText = isHidden(debts)
      ? MASKED_AMOUNT
      : formatCurrency(submit.amount, currency, { showSymbol: false });
    return run(
      {
        debt_ids: debts.map((d) => d.id),
        account_id: submit.accountId,
        payment_amount: submit.amount,
        excess_category_id: submit.excessCategoryId,
        settle_with_work: submit.settleWithWork || undefined,
        work_note: submit.workNote,
        work_category_id: submit.workCategoryId,
      },
      (result) => {
        const closed = closedOnly(result);
        if (closed.length === result.debts.length && closed.length > 1) return 'Долги закрыты';
        if (closed.length === 1) return `Закрыли ${quoted(closed[0])}`;
        if (closed.length > 1) return `Закрыли долгов: ${closed.length}`;
        return submit.settleWithWork
          ? `Засчитали отработку ${amountText}`
          : `Записали возврат ${amountText}`;
      },
    );
  }

  /** Прощение всего остатка без денег: нулевая сумма с `forgive_remainder`. */
  function forgiveAll(debts: Debt[], accountId: string) {
    const amounts = formatSettledAmounts(remainingByCurrency(debts), isHidden(debts));
    const title =
      debts[0]?.debt_type === 'taken' ? `Вам простили ${amounts}` : `Простили ${amounts}`;
    return run(
      {
        debt_ids: debts.map((d) => d.id),
        account_id: accountId,
        payment_amount: 0,
        forgive_remainder: true,
      },
      () => title,
    );
  }

  return { isSettling, payAll, payPart, forgiveAll, undo };
}

function quoted(debt: Debt): string {
  return `«${getDebtTitle(debt)}»`;
}
