import type { Transaction } from '@/entities/transaction';
import { DEBT_CATEGORY_IDS } from '@/entities/category';
import type { CryptoCurrency } from '@/entities/crypto';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';

type CryptoRates = ReadonlyMap<string, Pick<CryptoCurrency, 'usd_rate'>>;

const NO_CRYPTO_RATES: CryptoRates = new Map();

/** Крипто-операция в USD: снимок в доле `baseAmount`, без него — живой курс; `null` — оценить нечем. */
function cryptoUsdValue(tx: Transaction, baseAmount: number, rates: CryptoRates): number | null {
  // Строки из сохранённого кэша могут прийти вовсе без поля.
  if (typeof tx.usd_value === 'number') {
    return tx.amount !== 0 ? (tx.usd_value * baseAmount) / tx.amount : 0;
  }
  const rate = rates.get(tx.currency)?.usd_rate;
  return rate ? baseAmount * rate : null;
}

/**
 * Compute the daily total for a group of transactions.
 *
 * Debt transactions are excluded — they are tracked in the debts section.
 * Handles net_amount for partial returns, currency conversion, and transfer exclusion.
 * Crypto goes through USD (ADR 0003): `convert` would count 1 BTC as 1 unit of `userCurrency`.
 */
export function computeDayTotal(
  txs: Transaction[],
  userCurrency: string,
  convert: (amount: number, from: string) => number,
  cryptoRates: CryptoRates = NO_CRYPTO_RATES,
): number {
  return txs.reduce((sum, tx) => {
    if (DEBT_CATEGORY_IDS.has(tx.category_id)) return sum;
    if (tx.is_debt_related) return sum;
    if (tx.type === 'transfer') return sum;

    const baseAmount =
      tx.type === 'expense' && tx.net_amount !== undefined ? tx.net_amount : tx.amount;

    let amount: number;
    if (!isFiatCurrencyCode(tx.currency)) {
      const usd = cryptoUsdValue(tx, baseAmount, cryptoRates);
      if (usd === null) return sum;
      amount = convert(usd, 'USD');
    } else {
      amount = tx.currency !== userCurrency ? convert(baseAmount, tx.currency) : baseAmount;
    }

    return sum + (tx.type === 'income' ? amount : -amount);
  }, 0);
}
