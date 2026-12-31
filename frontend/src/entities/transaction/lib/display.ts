import { TRANSFER_COLOR } from '@/shared/config/colors';
import type { Transaction } from '../model/types';
import { isExchange } from './exchange';

export const NO_CATEGORY_COLOR = '#64748b';

/** Иконка операции и её цвет: обмен и перевод — по типу, остальное — по категории. */
export function transactionIcon(
  tx: Transaction,
  category?: { icon?: string; color?: string },
): { name: string; color: string } {
  if (isExchange(tx)) return { name: 'currency_exchange', color: TRANSFER_COLOR };
  if (tx.type === 'transfer') return { name: 'swap_horiz', color: TRANSFER_COLOR };
  return { name: category?.icon || 'receipt_long', color: category?.color || NO_CATEGORY_COLOR };
}

/** Заголовок операции в лентах: обмен и перевод называются по типу, остальное — по категории. */
export function transactionTitle(tx: Transaction, categoryName?: string): string {
  if (isExchange(tx)) return 'Обмен';
  if (tx.type === 'transfer') return 'Перевод';
  return categoryName || 'Транзакция';
}

const PRIMARY_TEXT = 'text-text-primary-light dark:text-text-primary-dark';

/** Цвет суммы операции в лентах; `viewingAccountId` — лента одного счёта. */
export function transactionAmountClass(tx: Transaction, viewingAccountId?: string): string {
  if (tx.is_informational) return 'italic text-text-tertiary-light dark:text-text-tertiary-dark';
  if (tx.type === 'adjustment') return tx.is_debt_related ? 'text-danger' : 'text-success';
  if (isExchange(tx)) return PRIMARY_TEXT;
  if (tx.type === 'transfer') {
    if (!viewingAccountId) return 'text-primary';
    return tx.to_account_id === viewingAccountId ? 'text-success' : 'text-danger';
  }
  return tx.type === 'income' ? 'text-success' : PRIMARY_TEXT;
}
