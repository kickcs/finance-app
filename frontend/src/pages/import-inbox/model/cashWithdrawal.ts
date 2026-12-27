import type { AccountWithBalances } from '@/entities/account';
import type { TransactionFormData } from '@/features/add-transaction/model/useTransactionForm';
import { roundAmount } from '@/shared/lib/format/currency';

const ATM_FEE_PERCENT = 1;
/** Банкоматы выдают сумму, кратную этой купюре. */
const ATM_NOTE = 5_000;

type CashFee = Pick<TransactionFormData, 'feeAmount' | 'feeType'>;

/**
 * Комиссия внутри списания: банк присылает её одной суммой с наличными. Узнаём по купюрам:
 * 60 600 — это 60 000 на руки и 1%. Не сошлось — комиссии нет.
 */
export function detectCashFee(total: number, currency: string): number {
  if (currency !== 'UZS' || total <= 0) return 0;
  const cash = roundAmount(total / (1 + ATM_FEE_PERCENT / 100), currency);
  return cash % ATM_NOTE === 0 ? roundAmount(total - cash, currency) : 0;
}

/** Раскладывает списание на перевод и комиссию: вместе они дают сумму банка. */
export function withCashTotal(
  form: TransactionFormData,
  total: number,
  { feeAmount, feeType }: CashFee = {
    feeAmount: detectCashFee(total, form.currency),
    feeType: 'fixed',
  },
): TransactionFormData {
  const cash = feeType === 'percent' ? total / (1 + feeAmount / 100) : total - feeAmount;
  const amount = Math.max(0, roundAmount(cash, form.currency));
  const isSameCurrency = !form.toCurrency || form.toCurrency === form.currency;
  return {
    ...form,
    amount,
    feeAmount,
    feeType,
    toAmount: isSameCurrency ? amount : form.toAmount,
  };
}

/** Куда легли наличные: счёт прошлого снятия, иначе единственный счёт типа «Наличные». */
export function findCashAccount(
  accounts: readonly AccountWithBalances[],
  suggestedId: string | null,
): AccountWithBalances | null {
  const suggested = accounts.find((account) => account.id === suggestedId);
  if (suggested) return suggested;
  const cash = accounts.filter((account) => account.type === 'cash');
  return cash.length === 1 ? cash[0] : null;
}
