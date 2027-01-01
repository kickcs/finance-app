import { ref } from 'vue';
import {
  alreadyRecordedToast,
  debtsApi,
  quoteDebtTitle,
  sumByCurrency,
  type CloseAllInput,
  type CloseAllResult,
  type CurrencySum,
  type Debt,
  type WorkOffInput,
} from '@/entities/debt';
import { queryClient } from '@/shared/api/queryClient';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { getServerErrorMessage, wasRejected } from '@/shared/api/http';
import { createRecordKeys } from '@/shared/api/recordOnce';
import { formatCurrency, MASKED_AMOUNT } from '@/shared/lib/format/currency';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { useHaptics } from '@/shared/lib/haptics';
import { useToast, type ToastOptions } from '@/shared/ui';
import { commitCloseAll } from './commitCloseAll';

/** Что набрано в шторке: сумма обязательна, переплата и отработка — по случаю. */
export interface SettlePartSubmit
  extends Pick<CloseAllInput, 'account_id' | 'excess_category_id'>, WorkOffInput {
  payment_amount: number;
}

/**
 * Итог записи. `rejected` — сервер ответил отказом, значит ничего не записано.
 */
export type SettleOutcome = { ok: true } | { ok: false; rejected: boolean };

/** Набранное в шторке вместе с долгами, которые оно гасит. */
export type SettleRequest = { debts: Debt[] } & SettlePartSubmit;

/** Суммы по валютам одной строкой: у человека бывают долги в разных валютах. */
export function formatSettledAmounts(amounts: CurrencySum[], hidden: boolean): string {
  if (hidden) return MASKED_AMOUNT;
  const single = amounts.length === 1;
  return amounts
    .map(({ currency, amount }) => formatCurrency(amount, currency, { showSymbol: !single }))
    .join(' + ');
}

/**
 * Расчёты по долгам одной стороны человека: «вернул всё», «вернул часть», «простить»,
 * «отработал». Все идут одним расчётом с общим `settlement_id`, поэтому «Отменить» в
 * тосте снимает его целиком, сколько бы долгов он ни задел.
 */
export function useSettleDebts(userId: () => string | null) {
  const { toast } = useToast();
  const { trigger } = useHaptics();
  const isSettling = ref(false);
  // Ключ — на набор долгов: на экране можно перейти к другому человеку.
  const keyOf = createRecordKeys();

  async function undo(settlementId: string): Promise<boolean> {
    const uid = userId();
    try {
      await debtsApi.reverseSettlement(settlementId);
      return true;
    } catch (e) {
      toast({
        title: 'Не удалось отменить',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      return false;
    } finally {
      if (uid) invalidateDebtRelated(queryClient, uid).catch(() => {});
    }
  }

  async function run(
    input: CloseAllInput,
    describe: (result: CloseAllResult) => Pick<ToastOptions, 'title' | 'description'>,
  ): Promise<SettleOutcome> {
    const uid = userId();
    if (!uid || isSettling.value) return { ok: false, rejected: true };
    isSettling.value = true;
    const shown = toast({ title: 'Записываем', variant: 'pending' });
    try {
      const key = keyOf([...input.debt_ids].sort().join());
      const { result, earlier } = await commitCloseAll(uid, input, key);
      trigger('success');
      const settlementId = earlier ? earlier.settlement_id : result.settlement_id;
      shown.update({
        ...(earlier ? alreadyRecordedToast(earlier) : { ...describe(result), variant: 'undo' }),
        action: settlementId
          ? { label: 'Отменить', doneTitle: 'Отменили', onClick: () => undo(settlementId) }
          : undefined,
      });
      return { ok: true };
    } catch (e) {
      shown.update({
        title: 'Не удалось записать',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      return { ok: false, rejected: wasRejected(e) };
    } finally {
      isSettling.value = false;
    }
  }

  const isHidden = (debts: Debt[]) => debts.some((d) => d.is_private);
  const closedOnly = (result: CloseAllResult) => result.debts.filter((d) => d.is_closed);

  /** Весь остаток каждого долга: суммы не шлём, поэтому разные валюты гасятся вместе. */
  function payAll(debts: Debt[], accountId: string, accountName: string) {
    const amounts = formatSettledAmounts(sumByCurrency(debts), isHidden(debts));
    const where = debts[0]?.debt_type === 'taken' ? 'со счёта' : 'на';
    const head = debts.length === 1 ? 'Долг закрыт' : 'Долги закрыты';
    return run({ debt_ids: debts.map((d) => d.id), account_id: accountId }, () => ({
      title: head,
      description: `${amounts} ${where} «${accountName}»`,
    }));
  }

  /** Часть суммы, старые долги первыми; переплата — доходом или расходом, отработка — без счёта. */
  function payPart(debts: Debt[], submit: SettlePartSubmit) {
    const currency = debts[0]?.currency || DEFAULT_CURRENCY;
    const amountText = isHidden(debts)
      ? MASKED_AMOUNT
      : formatCurrency(submit.payment_amount, currency, { showSymbol: false });
    const titleOf = (result: CloseAllResult) => {
      const closed = closedOnly(result);
      if (closed.length === result.debts.length && closed.length > 1) return 'Долги закрыты';
      if (closed.length === 1) return `Закрыли ${quoteDebtTitle(closed[0])}`;
      if (closed.length > 1) return `Закрыли долгов: ${closed.length}`;
      return submit.settle_with_work
        ? `Засчитали отработку ${amountText}`
        : `Записали платёж ${amountText}`;
    };
    return run({ debt_ids: debts.map((d) => d.id), ...submit }, (result) => ({
      title: titleOf(result),
    }));
  }

  /** Прощение всего остатка без денег: нулевая сумма с `forgive_remainder`. */
  function forgiveAll(debts: Debt[], accountId: string) {
    const amounts = formatSettledAmounts(sumByCurrency(debts), isHidden(debts));
    const title =
      debts[0]?.debt_type === 'taken' ? `Вам простили ${amounts}` : `Простили ${amounts}`;
    return run(
      {
        debt_ids: debts.map((d) => d.id),
        account_id: accountId,
        payment_amount: 0,
        forgive_remainder: true,
      },
      () => ({ title }),
    );
  }

  return { isSettling, payAll, payPart, forgiveAll };
}
