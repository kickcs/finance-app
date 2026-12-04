import type { Transaction } from '../model/types';

/** Перевод на тот же счёт в другой валюте — обмен внутри места (USDT → BTC), а не перевод. */
export function isExchange(tx: Transaction): boolean {
  return (
    tx.type === 'transfer' &&
    tx.to_account_id === tx.account_id &&
    !!tx.to_currency &&
    tx.to_currency !== tx.currency
  );
}
