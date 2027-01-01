/** Поля строки, от которых зависит её влияние на остатки. */
export interface BalanceAffectingRow {
  type: string;
  accountId: string;
  amount: number;
  currency: string;
  isDebtRelated: boolean;
  toAccountId: string | null;
  toAmount: number | null;
  toCurrency: string | null;
}

/** Сдвиг остатка одного счёта в одной валюте. */
export interface BalanceEffect {
  accountId: string;
  currency: string;
  delta: number;
}

/**
 * Как проведённая строка двигает остатки: свой счёт — по направлению, у перевода получатель
 * ещё и получает сумму прихода.
 */
export function balanceEffects(row: BalanceAffectingRow): BalanceEffect[] {
  const effects: BalanceEffect[] = [
    {
      accountId: row.accountId,
      currency: row.currency,
      delta: ownAccountDirection(row.type, row.isDebtRelated) * row.amount,
    },
  ];
  if (
    row.type === 'transfer' &&
    row.toAccountId !== null &&
    row.toAmount !== null &&
    row.toCurrency !== null
  ) {
    effects.push({ accountId: row.toAccountId, currency: row.toCurrency, delta: row.toAmount });
  }
  return effects;
}

/** У корректировки `isDebtRelated` значит «минус». */
function ownAccountDirection(type: string, isDebtRelated: boolean): 1 | -1 | 0 {
  if (type === 'income') return 1;
  if (type === 'expense' || type === 'transfer') return -1;
  if (type === 'adjustment') return isDebtRelated ? -1 : 1;
  return 0;
}
