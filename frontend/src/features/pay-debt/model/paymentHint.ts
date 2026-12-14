import { getDebtTitle, sortDebtsOldestFirst, type Debt } from '@/entities/debt';
import { formatMasked } from '@/shared/lib/format/currency';
import { pluralize } from '@/shared/lib/format/pluralize';

export interface PaymentHintInput {
  /** Открытые долги одной стороны и одной валюты, в любом порядке. */
  debts: Debt[];
  amount: number;
  direction: 'given' | 'taken';
  /** Отработка: переплаты не бывает, сумму сверху подрезает шторка. */
  byWork?: boolean;
}

/** Сколько гасится в каждом долге — старые первыми, как распределит сервер (`sortOldestFirst`). */
export function allocatePayment(
  debts: Debt[],
  amount: number,
): { debt: Debt; paid: number; closes: boolean }[] {
  let budget = amount;
  return sortDebtsOldestFirst(debts).map((debt) => {
    const paid = Math.max(0, Math.min(budget, debt.remaining_amount));
    budget -= paid;
    return { debt, paid, closes: paid >= debt.remaining_amount };
  });
}

/** Название долга в кавычках; длинный комментарий в одну строку подсказки не влезет. */
function quoted(debt: Debt): string {
  const title = getDebtTitle(debt);
  return `«${title.length > 24 ? `${title.slice(0, 23).trimEnd()}…` : title}»`;
}

/** Одна строка под суммой: куда пойдут деньги и что останется. */
export function buildPaymentHint({ debts, amount, direction, byWork }: PaymentHintInput): string {
  const rows = allocatePayment(debts, amount);
  if (rows.length === 0) return '';

  const hidden = debts.some((d) => d.is_private);
  const money = (value: number) =>
    formatMasked(value, debts[0].currency, hidden, { showSymbol: false });
  const total = debts.reduce((sum, d) => sum + d.remaining_amount, 0);
  const left = Math.max(0, total - amount);
  const single = rows.length === 1;
  const [first] = rows;

  if (amount <= 0) {
    return single ? `Остаток ${money(total)}` : `Пойдёт сначала в ${quoted(first.debt)}`;
  }
  if (amount > total && !byWork) {
    const kind = direction === 'given' ? 'доходом' : 'расходом';
    return `Лишние ${money(amount - total)} запишутся ${kind}`;
  }
  if (amount >= total) return single ? 'Это весь долг, он закроется' : 'Закроет все долги';
  if (single) return `Останется ${money(left)}`;
  if (!first.closes) return `В ${quoted(first.debt)}, останется ${money(left)}`;

  const closed = rows.filter((row) => row.closes && row.paid > 0);
  const what =
    closed.length === 1
      ? quoted(closed[0].debt)
      : closed.length === 2
        ? `${quoted(closed[0].debt)} и ${quoted(closed[1].debt)}`
        : `${closed.length} ${pluralize(closed.length, 'долг', 'долга', 'долгов')}`;
  return `Закроет ${what}, останется ${money(left)}`;
}
