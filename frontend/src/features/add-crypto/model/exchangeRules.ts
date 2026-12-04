import type { AccountWithBalances } from '@/entities/account';
import { formatCoinQuantityExact, quantityDecimals, rateLine } from '@/entities/crypto';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { MAX_AMOUNT, TOO_BIG, type AddCryptoCheck } from './addCryptoRules';

type Balance = AccountWithBalances['balances'][number];

interface CoinRef {
  code: string;
  symbol: string;
}

/** Быстрые доли остатка под полем «Отдал». */
export const QUICK_SHARES = [
  { label: '25%', fraction: 0.25 },
  { label: '50%', fraction: 0.5 },
  { label: 'Всё', fraction: 1 },
] as const;

const COIN_SCALE = 1e8;
/** Остаток и набранная сумма — обе до 8 знаков: разница меньше этого — шум двоичной дроби. */
const EPSILON = 1e-9;

/** Что можно отдать в обмен: монеты счёта с остатком. Фиат сюда не входит — это уже покупка. */
export function exchangeableBalances(account: Pick<AccountWithBalances, 'balances'>): Balance[] {
  return account.balances.filter((b) => !isFiatCurrencyCode(b.currency) && b.balance > 0);
}

/** Отдают обычно то, чего на счёте больше всего по стоимости; без курсов — первую монету. */
export function defaultGaveCurrency(
  balances: readonly Balance[],
  usdPriceOf: (currency: string) => number | null,
): string | null {
  let best: { currency: string; usd: number } | null = null;
  for (const { currency, balance } of balances) {
    const price = usdPriceOf(currency);
    if (price === null) return balances[0].currency;
    const usd = price * balance;
    if (!best || usd > best.usd) best = { currency, usd };
  }
  return best?.currency ?? null;
}

/** Доля остатка вниз до 8 знаков; «Всё» — ровно остаток, иначе округление оставило бы пыль. */
export function quickAmount(available: number, fraction: number): number {
  if (!(available > 0)) return 0;
  if (fraction >= 1) return available;
  // toFixed гасит хвост двоичной дроби: 2594,925 × 1e8 иначе округлилось бы вниз до …99999.
  return Math.floor(Number((available * fraction * COIN_SCALE).toFixed(2))) / COIN_SCALE;
}

const roundTo = (value: number, decimals: number) => Number(value.toFixed(decimals));

/**
 * «Получил» по рыночному курсу, без комиссии биржи: столько знаков, чтобы последний стоил около
 * цента. 0 — курса одной из монет нет.
 */
export function marketQuantity(
  sent: number,
  gaveUsdPrice: number | null,
  gotUsdPrice: number | null,
): number {
  if (!(sent > 0) || !gaveUsdPrice || !gotUsdPrice) return 0;
  const raw = (sent * gaveUsdPrice) / gotUsdPrice;
  const rounded = roundTo(raw, quantityDecimals(gotUsdPrice));
  // Пыль не превращается в 0: тогда все 8 знаков.
  return rounded > 0 ? rounded : roundTo(raw, 8);
}

export interface ExchangeCheckInput {
  sent: number;
  gave: CoinRef | null;
  gaveUsdPrice: number | null;
  received: number;
  got: CoinRef | null;
  gotUsdPrice: number | null;
  /** Сколько отдаваемой монеты на счёте. */
  available: number;
  placeName: string;
}

const idle = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'idle' },
  canSubmit: false,
});
const error = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'error' },
  canSubmit: false,
});

/** Обмен внутри места: проверки в порядке важности, первая сработавшая занимает разрез. */
export function checkExchange(input: ExchangeCheckInput): AddCryptoCheck {
  const { sent, received, gave, got, available } = input;
  if (sent > MAX_AMOUNT || received > MAX_AMOUNT) return error(TOO_BIG);
  if (gave && got && gave.code === got.code) return error('Та же монета с двух сторон');
  if (gave && sent - available > EPSILON) {
    return error(
      available > 0
        ? `На «${input.placeName}» только ${formatCoinQuantityExact(available, gave.symbol)}`
        : `На «${input.placeName}» нет ${gave.symbol}`,
    );
  }
  if (!(sent > 0 && received > 0)) return idle('Впишите, сколько отдали и получили');
  if (!gave || !got) return idle('Выберите монету');

  const line = rateLine(
    { currency: gave.code, amount: sent, usdPrice: input.gaveUsdPrice },
    { currency: got.code, amount: received, usdPrice: input.gotUsdPrice },
  );
  return {
    seam: line
      ? { main: line.main, deviation: line.deviation, state: 'rate' }
      : { main: '', deviation: null, state: 'idle' },
    canSubmit: true,
  };
}
