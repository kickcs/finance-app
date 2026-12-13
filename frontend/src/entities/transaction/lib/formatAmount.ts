import { formatCurrency, COMPACT_FORMAT } from '@/shared/lib/format/currency';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import type { Transaction } from '../model/types';
import { isExchange } from './exchange';

interface FormatTransactionAmountOptions {
  /** Валюта на случай, если у операции её нет. */
  currency?: string;
  /** Лента одного счёта: перевод получает знак по направлению к этому счёту. */
  viewingAccountId?: string;
  format?: Parameters<typeof formatCurrency>[2];
}

/** Сумма операции со знаком, как её показывают в лентах. */
export function formatTransactionAmount(
  tx: Transaction,
  { currency, viewingAccountId, format = COMPACT_FORMAT }: FormatTransactionAmountOptions = {},
): string {
  const curr = tx.currency || currency || DEFAULT_CURRENCY;

  if (tx.is_informational) return formatCurrency(tx.amount, curr, format);

  if (tx.type === 'transfer') {
    if (viewingAccountId && !isExchange(tx)) {
      if (tx.to_account_id === viewingAccountId) {
        const amount = tx.to_amount ?? tx.amount;
        return `+${formatCurrency(amount, tx.to_currency || curr, format)}`;
      }
      return `-${formatCurrency(tx.amount, curr, format)}`;
    }
    return formatCurrency(tx.amount, curr, format);
  }

  if (tx.type === 'adjustment') {
    return `${tx.is_debt_related ? '-' : '+'}${formatCurrency(tx.amount, curr, format)}`;
  }

  // У расхода показываем net_amount, если он есть.
  const amount = tx.type === 'expense' && tx.net_amount !== undefined ? tx.net_amount : tx.amount;
  return `${tx.type === 'income' ? '+' : '-'}${formatCurrency(amount, curr, format)}`;
}
