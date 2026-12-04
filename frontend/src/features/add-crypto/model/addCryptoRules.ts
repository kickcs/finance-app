import type { AccountWithBalances } from '@/entities/account';
import { isCreditCard } from '@/entities/account/model/creditCard';
import { formatCoinQuantity, rateLine, type RateDeviation } from '@/entities/crypto';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import {
  formatCurrency,
  getCurrencyLabel,
  isFiatCurrencyCode,
  roundAmount,
} from '@/shared/lib/format/currency';
import { getCachedNumberFormat } from '@/shared/lib/format/intlCache';
import { toLocalISODate } from '@/shared/lib/date';

/** Предел DTO бэкенда: больше суммы он не примет. */
export const MAX_AMOUNT = 1e12;
/** Уведомление банка приходит не день в день с переводом, но и не через неделю. */
export const LINK_WINDOW_DAYS = 3;

/** Содержимое разреза билета: целиком передаётся в `RateSeam`. */
export interface SeamView {
  main: string;
  deviation: RateDeviation | null;
  state: 'rate' | 'idle' | 'error';
}

export interface AddCryptoCheck {
  seam: SeamView;
  canSubmit: boolean;
}

interface CoinRef {
  code: string;
  symbol: string;
}

const idle = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'idle' },
  canSubmit: false,
});
const error = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'error' },
  canSubmit: false,
});
export const TOO_BIG = 'Больше 1 трлн не записать';

const isTooBig = (...amounts: number[]) => amounts.some((amount) => amount > MAX_AMOUNT);

/**
 * Сколько можно списать: у кредитки — лимит плюс баланс (минус на ней — уже долг банку). `null` —
 * предела не знаем (кредитка без лимита), проверять нечего.
 */
export function spendableBalance(account: AccountWithBalances, currency: string): number | null {
  const balance = account.balances.find((b) => b.currency === currency)?.balance ?? 0;
  if (!isCreditCard(account)) return balance;
  const limit = account.credit_limit;
  return typeof limit === 'number' && limit > 0 ? limit + balance : null;
}

/**
 * Цена единицы фиата в USD по курсам от основной валюты (`rates[X]` — сколько X за единицу
 * основной). `null` — курса нет.
 */
export function fiatUsdPrice(
  currency: string,
  baseCurrency: string,
  rates: Readonly<Record<string, number>> | null | undefined,
): number | null {
  if (currency === 'USD') return 1;
  if (!rates) return null;
  const usdPerBase = baseCurrency === 'USD' ? 1 : rates.USD;
  if (!usdPerBase) return null;
  if (currency === baseCurrency) return usdPerBase;
  const perBase = rates[currency];
  return perBase ? usdPerBase / perBase : null;
}

export interface TransferCheckInput {
  sent: number;
  sentCurrency: string;
  sentUsdPrice: number | null;
  received: number;
  coin: CoinRef | null;
  coinUsdPrice: number | null;
  sourceName: string;
  /** `null` — предела нет. */
  spendable: number | null;
  /** Сумма из уведомления банка: остаток в приложении ещё не уменьшен, сверять не с чем. */
  linked: boolean;
  /** Место — тот же счёт, что источник. */
  sameAccount: boolean;
}

/** Перевод со счёта: проверки в порядке важности, первая сработавшая занимает разрез. */
export function checkTransfer(input: TransferCheckInput): AddCryptoCheck {
  const { sent, received, coin } = input;
  if (isTooBig(sent, received)) return error(TOO_BIG);
  if (!(sent > 0 && received > 0)) return idle('Впишите, сколько ушло и пришло');
  if (!coin) return idle('Выберите монету');

  const sameCurrency = input.sentCurrency === coin.code;
  if (input.sameAccount && sameCurrency) return error('Тот же счёт и та же монета');

  if (!input.linked && input.spendable !== null && sent > input.spendable) {
    return error(
      input.spendable > 0
        ? `На «${input.sourceName}» только ${formatCurrency(input.spendable, input.sentCurrency)}`
        : `На «${input.sourceName}» нет ${getCurrencyLabel(input.sentCurrency)}`,
    );
  }

  // Та же монета с двух сторон: разница — комиссия сети, а курса нет.
  if (sameCurrency) {
    const fee = roundAmount(sent - received, coin.code);
    if (fee < 0) return error('Пришло больше, чем ушло');
    return {
      seam: {
        main:
          fee === 0
            ? 'Без комиссии сети'
            : `Комиссия сети ${formatCoinQuantity(fee, coin.symbol, input.coinUsdPrice)}`,
        deviation: null,
        state: 'rate',
      },
      canSubmit: true,
    };
  }

  const line = rateLine(
    { currency: input.sentCurrency, amount: sent, usdPrice: input.sentUsdPrice },
    { currency: coin.code, amount: received, usdPrice: input.coinUsdPrice },
  );
  return {
    seam: line
      ? { main: line.main, deviation: line.deviation, state: 'rate' }
      : { main: '', deviation: null, state: 'idle' },
    canSubmit: true,
  };
}

const AVERAGE_PRICE: RateDeviation = {
  text: 'средняя цена',
  short: 'средняя цена',
  tone: 'neutral',
};

/** «Уже было»: уплаченное необязательно, без него позицию оценят по курсу. */
export function checkOpening(input: {
  paidUsd: number;
  received: number;
  coin: CoinRef | null;
  coinUsdPrice: number | null;
}): AddCryptoCheck {
  const { paidUsd, received, coin } = input;
  if (isTooBig(paidUsd, received)) return error(TOO_BIG);
  if (received > 0 && !coin) return idle('Выберите монету');
  const canSubmit = received > 0 && !!coin;
  if (canSubmit && paidUsd > 0) {
    const line = rateLine(
      { currency: 'USD', amount: paidUsd, usdPrice: 1 },
      { currency: coin.code, amount: received, usdPrice: input.coinUsdPrice },
    );
    if (line)
      return { seam: { main: line.main, deviation: AVERAGE_PRICE, state: 'rate' }, canSubmit };
  }
  return { ...idle('Без суммы оценим по сегодняшнему курсу'), canSubmit };
}

/** Когда произошло списание: у уведомления без разобранной даты — когда оно пришло. */
export function importMoment(item: Pick<ImportedTransaction, 'occurred_at' | 'created_at'>) {
  return item.occurred_at ?? item.created_at;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function calendarDayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

/**
 * Уведомления из подтверждения, которые и есть этот перевод: списание с того же счёта в той же
 * валюте, та же сумма с точностью до единицы, в пределах трёх дней от даты формы. Свежие сверху.
 */
export function findLinkCandidates(
  items: readonly ImportedTransaction[],
  query: { accountId: string; currency: string; amount: number; date: string },
): ImportedTransaction[] {
  if (!(query.amount > 0)) return [];
  return items
    .filter(
      (item) =>
        item.status === 'pending' &&
        item.type === 'expense' &&
        item.suggested_account_id === query.accountId &&
        item.currency === query.currency &&
        item.amount !== null &&
        Math.abs(Math.abs(item.amount) - query.amount) < 1 &&
        calendarDayDistance(toLocalISODate(new Date(importMoment(item))), query.date) <=
          LINK_WINDOW_DAYS,
    )
    .sort((a, b) => Date.parse(importMoment(b)) - Date.parse(importMoment(a)));
}

const USD_WHOLE = { style: 'currency', currency: 'USD', maximumFractionDigits: 0 } as const;
const USD_CENTS = { style: 'currency', currency: 'USD', minimumFractionDigits: 2 } as const;
const USD_COMPACT = {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
} as const;

/** Оценка в USD (ADR 0003): от тысячи без центов, от миллиона компактно. */
export function formatUsdEstimate(value: number): string {
  if (value > 0 && value < 0.01) return 'меньше $0.01';
  const options = value >= 1e6 ? USD_COMPACT : value >= 1000 ? USD_WHOLE : USD_CENTS;
  return getCachedNumberFormat('en-US', options).format(value);
}

/** Строка под количеством: «≈ $10,373 по сегодняшнему курсу». `null` — оценить нечем. */
export function usdEstimateLine(quantity: number, usdPrice: number | null): string | null {
  if (!(quantity > 0) || usdPrice === null || !(usdPrice > 0)) return null;
  return `≈ ${formatUsdEstimate(quantity * usdPrice)} по сегодняшнему курсу`;
}

/** Фиатный баланс в основной валюте, иначе первый фиатный, иначе первый любой. */
export function defaultSourceCurrency(
  account: AccountWithBalances,
  baseCurrency: string,
): string | null {
  const { balances } = account;
  return (
    balances.find((b) => b.currency === baseCurrency)?.currency ??
    balances.find((b) => isFiatCurrencyCode(b.currency))?.currency ??
    balances[0]?.currency ??
    null
  );
}
