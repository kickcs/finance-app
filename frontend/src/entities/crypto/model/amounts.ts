import {
  CURRENCIES,
  formatCurrency,
  getCurrencyLabel,
  getCurrencySymbol,
  isFiatCurrencyCode,
} from '@/shared/lib/format/currency';
import { getCachedNumberFormat } from '@/shared/lib/format/intlCache';
import { pluralize } from '@/shared/lib/format/pluralize';

/** Количество монет пишется по-русски, как и суммы в сумах. */
const LOCALE = 'ru-RU';
const NBSP = '\u00a0';
/** Количество криптовалюты ведётся до 8 знаков (ADR 0002). */
const MAX_DECIMALS = 8;
const SMALLEST_QUANTITY = 10 ** -MAX_DECIMALS;
/** С миллиона штук количество пишется компактно: «1,16 млрд PEPE». */
const COMPACT_FROM = 1e6;

function formatNumber(value: number, maximumFractionDigits: number): string {
  return getCachedNumberFormat(LOCALE, { maximumFractionDigits }).format(value);
}

/** Знаков после запятой столько, чтобы последний стоил около цента; без цены — все 8. */
export function quantityDecimals(usdPrice: number | null): number {
  if (usdPrice === null || !Number.isFinite(usdPrice) || usdPrice <= 0) return MAX_DECIMALS;
  return Math.min(MAX_DECIMALS, Math.max(0, Math.ceil(Math.log10(usdPrice * 100))));
}

function formatQuantityNumber(quantity: number, usdPrice: number | null, compact: boolean): string {
  if (compact && Math.abs(quantity) >= COMPACT_FROM) {
    return getCachedNumberFormat(LOCALE, {
      notation: 'compact',
      maximumSignificantDigits: 3,
    }).format(quantity);
  }
  const decimals = quantityDecimals(usdPrice);
  // Пыль не превращается в 0: «0 BTC» на непустом счёте выглядел бы ошибкой.
  if (quantity > 0 && Number(quantity.toFixed(decimals)) === 0) {
    if (quantity < SMALLEST_QUANTITY)
      return `меньше ${formatNumber(SMALLEST_QUANTITY, MAX_DECIMALS)}`;
    return formatNumber(Number(quantity.toPrecision(2)), MAX_DECIMALS);
  }
  return formatNumber(quantity, decimals);
}

/**
 * Количество монет для списков и подписей: «0,1771 BTC», «1,16 млрд PEPE». Точное значение —
 * `formatCoinQuantityExact`, его кладут в `title`.
 */
export function formatCoinQuantity(
  quantity: number,
  symbol: string,
  usdPrice: number | null,
  options: { compact?: boolean } = {},
): string {
  return `${formatQuantityNumber(quantity, usdPrice, options.compact ?? false)}${NBSP}${symbol}`;
}

/** Количество со всеми восемью знаками, без хвостовых нулей. */
export function formatCoinQuantityExact(quantity: number, symbol: string): string {
  return `${formatNumber(quantity, MAX_DECIMALS)}${NBSP}${symbol}`;
}

/** Сторона обмена: сколько и чего, плюс цена единицы в USD, если она известна. */
export interface RateSide {
  currency: string;
  amount: number;
  usdPrice: number | null;
}

export type RateDeviationTone = 'neutral' | 'warning';

export interface RateDeviation {
  text: string;
  /** Короче, когда полный текст не влез рядом с курсом. */
  short: string;
  tone: RateDeviationTone;
}

export interface RateLine {
  main: string;
  deviation: RateDeviation | null;
}

/** Дешёвую монету считаем лотами, чтобы курс не начинался с «0,0000». */
const LOTS = [
  { size: 1, label: '1' },
  { size: 1e3, label: `1${NBSP}000` },
  { size: 1e6, label: `1${NBSP}млн` },
  { size: 1e9, label: `1${NBSP}млрд` },
] as const;

/** Отклонение меньше 0,05% — это «по рынку»: точнее рыночную цену всё равно не знаем. */
const MARKET_TOLERANCE = 0.0005;
const SIGNIFICANT_QUOTE = 1000;

/**
 * Курс считается за монету, а не за фиат; из двух монет (или двух фиатов) — за более дорогую.
 * Без обеих цен дороже та, которой отдали или получили меньше единиц.
 */
function isBase(side: RateSide, other: RateSide): boolean {
  const fiat = isFiatCurrencyCode(side.currency);
  if (fiat !== isFiatCurrencyCode(other.currency)) return !fiat;
  if (side.usdPrice && other.usdPrice) return side.usdPrice > other.usdPrice;
  return side.amount < other.amount;
}

function formatQuote(value: number, currency: string): string {
  if (!isFiatCurrencyCode(currency)) {
    const number =
      value >= SIGNIFICANT_QUOTE
        ? formatNumber(value, 0)
        : getCachedNumberFormat(LOCALE, { maximumSignificantDigits: 4 }).format(value);
    return `${number}${NBSP}${getCurrencySymbol(currency)}`;
  }
  // Мелкий сум тоже компактно — ради дробной части: без копеек «3,6» превратилось бы в «4».
  const wholeOnly = CURRENCIES[currency]?.decimals === 0;
  const compact = value >= 1e6 || (wholeOnly && value < 100);
  return formatCurrency(value, currency, { compact });
}

function formatPercent(fraction: number): string {
  const percent = fraction * 100;
  return `${formatNumber(percent, percent >= 10 ? 0 : 1)}%`;
}

function formatTimes(ratio: number): string {
  const value = ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10;
  const word = Number.isInteger(value) ? pluralize(value, 'раз', 'раза', 'раз') : 'раза';
  return `${formatNumber(value, 1)}${NBSP}${word}`;
}

function deviationOf(gave: RateSide, got: RateSide): RateDeviation | null {
  if (!gave.usdPrice || !got.usdPrice) return null;
  const ratio = (gave.amount * gave.usdPrice) / (got.amount * got.usdPrice);
  if (!Number.isFinite(ratio) || ratio <= 0) return null;

  // В разы от рынка — скорее опечатка в сумме, чем реальная сделка.
  if (ratio >= 2 || ratio <= 0.5) {
    const short =
      ratio >= 2 ? `в ${formatTimes(ratio)} дороже` : `в ${formatTimes(1 / ratio)} дешевле`;
    return { text: `${short} рынка`, short, tone: 'warning' };
  }

  const premium = ratio - 1;
  if (Math.abs(premium) < MARKET_TOLERANCE) {
    return { text: 'по рынку', short: 'по рынку', tone: 'neutral' };
  }
  const short = `${premium > 0 ? '+' : '\u2212'}${formatPercent(Math.abs(premium))}`;
  // Получить больше, чем стоит отданное, — подозрительно: наценка продавца бывает только сверху.
  return { text: `${short} к рынку`, short, tone: premium < 0 ? 'warning' : 'neutral' };
}

/**
 * Курс обмена для разреза «билета» и отклонение от рынка отдельной плашкой. `null`, если курса
 * нет: сумма не вписана или по обе стороны одна валюта — там вместо курса комиссия сети.
 */
export function rateLine(gave: RateSide, got: RateSide): RateLine | null {
  if (gave.currency === got.currency || !(gave.amount > 0) || !(got.amount > 0)) return null;

  const gaveIsBase = isBase(gave, got);
  const base = gaveIsBase ? gave : got;
  const quote = gaveIsBase ? got : gave;
  const perUnit = quote.amount / base.amount;
  const lot = LOTS.find(({ size }) => perUnit * size >= 1) ?? LOTS[LOTS.length - 1];

  return {
    main: `${lot.label}${NBSP}${getCurrencyLabel(base.currency)} = ${formatQuote(perUnit * lot.size, quote.currency)}`,
    deviation: deviationOf(gave, got),
  };
}
