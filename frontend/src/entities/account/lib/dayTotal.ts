import type { Transaction } from '@/shared/api/database.types';
import { DEBT_CATEGORY_IDS } from '@/entities/category';

/** Валюта итога дня: у счёта с одним балансом — его, у многовалютного — валюта профиля. */
export function dayTotalCurrency(
  balances: readonly { currency: string }[] | undefined,
  fallback: string,
): string {
  return balances?.length === 1 ? balances[0].currency : fallback;
}

/**
 * Итог дня по счёту: входящее прибавляет, исходящее вычитает. Суммы в других валютах не
 * складываются; если в валюте итога ничего нет — `null`, итог не показывается.
 */
export function accountDayTotal(
  txs: readonly Transaction[],
  accountId: string | null,
  currency: string,
): number | null {
  let total = 0;
  let counted = false;
  const add = (value: number, valueCurrency: string | null | undefined) => {
    if (valueCurrency !== currency) return;
    total += value;
    counted = true;
  };

  for (const tx of txs) {
    if (tx.category_id && DEBT_CATEGORY_IDS.has(tx.category_id)) continue;
    if (tx.type !== 'transfer') {
      add(tx.type === 'income' ? tx.amount : -tx.amount, tx.currency);
      continue;
    }
    // У конвертации внутри счёта обе стороны на этом счёте.
    if (tx.account_id === accountId) add(-tx.amount, tx.currency);
    if (tx.to_account_id === accountId) add(tx.to_amount ?? 0, tx.to_currency ?? tx.currency);
  }
  return counted ? total : null;
}
