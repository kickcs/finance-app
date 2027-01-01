/**
 * Currency formatting utilities
 */

import { shallowReactive } from 'vue';
import { getCachedNumberFormat } from './intlCache';

export interface CurrencyConfig {
  code: string;
  symbol: string;
  locale: string;
  decimals: number;
}

export const CURRENCIES: Record<string, CurrencyConfig> = {
  USD: { code: 'USD', symbol: '$', locale: 'en-US', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', locale: 'de-DE', decimals: 2 },
  RUB: { code: 'RUB', symbol: '₽', locale: 'ru-RU', decimals: 2 },
  UZS: { code: 'UZS', symbol: 'сўм', locale: 'ru-RU', decimals: 0 },
  GBP: { code: 'GBP', symbol: '£', locale: 'en-GB', decimals: 2 },
  CNY: { code: 'CNY', symbol: '¥', locale: 'zh-CN', decimals: 2 },
};

/** Код ISO 4217 — ровно три буквы; ключ криптовалюты никогда не имеет такой формы (ADR 0004). */
const FIAT_CODE = /^[A-Z]{3}$/;

export function isFiatCurrencyCode(code: string): boolean {
  return FIAT_CODE.test(code);
}

/** Количество криптовалюты ведётся до 8 знаков (ADR 0002). */
const NON_FIAT_DECIMALS = 8;
/** Интерфейс русскоязычный, как и у сумм в сумах. */
const NON_FIAT_LOCALE = 'ru-RU';

interface FormatCurrencyOptions {
  showSymbol?: boolean;
  compact?: boolean;
  showSign?: boolean;
}

/** Intl со стилем `currency` не знает нефиатных кодов, поэтому число отдельно, код после него. */
function formatNonFiat(amount: number, code: string, options: FormatCurrencyOptions): string {
  const { showSymbol = true, compact = false, showSign = false } = options;
  const formatter = getCachedNumberFormat(NON_FIAT_LOCALE, {
    ...(compact
      ? { notation: 'compact', maximumSignificantDigits: 3 }
      : { maximumFractionDigits: NON_FIAT_DECIMALS }),
    signDisplay: showSign ? 'exceptZero' : 'auto',
  });
  const number = formatter.format(amount);
  return showSymbol ? `${number}\u00a0${getCurrencySymbol(code)}` : number;
}

/**
 * Format amount with currency
 */
export function formatCurrency(
  amount: number,
  currencyCode: string = 'USD',
  options?: FormatCurrencyOptions,
): string {
  if (!isFiatCurrencyCode(currencyCode)) return formatNonFiat(amount, currencyCode, options ?? {});

  const config = CURRENCIES[currencyCode] ?? CURRENCIES.USD;
  const { showSymbol = true, compact = false, showSign = false } = options ?? {};

  const formatter = getCachedNumberFormat(config.locale, {
    style: showSymbol ? 'currency' : 'decimal',
    currency: config.code,
    minimumFractionDigits: compact ? 0 : config.decimals,
    maximumFractionDigits: compact ? 2 : config.decimals,
    notation: compact ? 'compact' : 'standard',
    signDisplay: showSign ? 'exceptZero' : 'auto',
  });

  return formatter.format(amount);
}

/** Reusable compact formatting option */
export const COMPACT_FORMAT = { compact: true } as const;

/**
 * Компактно и без символа валюты — для плотных списков и осей, где валюта уже
 * названа рядом, а её повтор в каждой строке только съедает ширину.
 */
export const COMPACT_BARE_FORMAT = { compact: true, showSymbol: false } as const;

/** Знаков после запятой у суммы в валюте: у фиата как в `formatCurrency`, у криптовалюты — 8. */
export function currencyDecimals(currencyCode: string): number {
  if (!isFiatCurrencyCode(currencyCode)) return NON_FIAT_DECIMALS;
  return (CURRENCIES[currencyCode] ?? CURRENCIES.USD).decimals;
}

/**
 * Тикеры криптовалют по ключу валюты: сам ключ выводится из id каталога и человеку ничего не
 * говорит. Реактивно, чтобы суммы, нарисованные до загрузки справочника, сменили подпись.
 */
const registeredSymbols = shallowReactive(new Map<string, string>());

export function registerCurrencySymbols(entries: Iterable<readonly [string, string]>): void {
  for (const [code, symbol] of entries) registeredSymbols.set(code, symbol);
}

/** Стейблкоины держатся как доллары: восемь знаков у «200,00000000 USDT» — только шум. */
const stablecoins = shallowReactive(new Set<string>());

export function registerStablecoins(codes: Iterable<string>): void {
  for (const code of codes) stablecoins.add(code);
}

const STABLECOIN_DECIMALS = 2;

/**
 * Get currency symbol
 */
export function getCurrencySymbol(currencyCode: string): string {
  return CURRENCIES[currencyCode]?.symbol ?? registeredSymbols.get(currencyCode) ?? currencyCode;
}

/** Название валюты в подписях: код у фиата, тикер у криптовалюты вместо её ключа. */
export function getCurrencyLabel(currencyCode: string): string {
  return isFiatCurrencyCode(currencyCode) ? currencyCode : getCurrencySymbol(currencyCode);
}

export interface QuantityParts {
  value: string;
  /** Незначащие нули дробной части: интерфейс их приглушает. */
  trailingZeros: string;
  /** Подпись валюты отдельно; у фиата она уже внутри `value`. */
  symbol: string;
}

const TRAILING_ZEROS = /^(.*?[,.]\d*?)(0*)$/;

/** Количество криптовалюты всегда с 8 знаками, чтобы совпадать с биржей; фиат — обычная сумма. */
export function formatQuantityParts(amount: number, currencyCode: string): QuantityParts {
  if (isFiatCurrencyCode(currencyCode)) {
    return { value: formatCurrency(amount, currencyCode), trailingZeros: '', symbol: '' };
  }
  const symbol = getCurrencySymbol(currencyCode);
  if (stablecoins.has(currencyCode)) {
    const value = getCachedNumberFormat(NON_FIAT_LOCALE, {
      minimumFractionDigits: STABLECOIN_DECIMALS,
      maximumFractionDigits: NON_FIAT_DECIMALS,
    }).format(amount);
    return { value, trailingZeros: '', symbol };
  }
  const formatted = getCachedNumberFormat(NON_FIAT_LOCALE, {
    minimumFractionDigits: NON_FIAT_DECIMALS,
    maximumFractionDigits: NON_FIAT_DECIMALS,
  }).format(amount);
  const [, value = formatted, trailingZeros = ''] = TRAILING_ZEROS.exec(formatted) ?? [];
  return { value, trailingZeros, symbol };
}

/** Проценты не привязаны к валюте, а интерфейс русскоязычный. */
const PERCENT_LOCALE = 'ru-RU';

/**
 * Format percentage
 *
 * Число идёт через Intl, а не через toFixed: тот всегда ставит точку, и рядом с
 * суммой «11,03 млн» доля читалась как «29.7%» — разные разделители в соседних
 * числах одной строки.
 */
export function formatPercentage(
  value: number,
  decimals: number = 1,
  showSign: boolean = false,
): string {
  const formatter = getCachedNumberFormat(PERCENT_LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    signDisplay: showSign ? 'exceptZero' : 'auto',
  });

  return `${formatter.format(value)}%`;
}

/**
 * Доля целого — для легенд и диаграмм, где проценты стоят колонкой и должны
 * читаться одинаково. Доли меньше процента показываются как «<1%»: «0%» рядом
 * с ненулевой суммой выглядит как ошибка счёта.
 */
export function formatShare(percent: number): string {
  if (percent > 0 && percent < 1) return '<1%';
  return formatPercentage(percent, 0);
}

/** Выше этого изменение считается от околонулевой базы и точное число ничего не измеряет. */
const PERCENT_DELTA_CAP = 999;

/**
 * Изменение к прошлому периоду. «48 154%» говорит ровно то же, что и «>999%» —
 * что в прошлом периоде было почти пусто, — зато не влезает в колонку.
 */
export function formatPercentDelta(delta: number, showSign = false): string {
  if (delta > PERCENT_DELTA_CAP) return `>${PERCENT_DELTA_CAP}%`;
  if (delta < -PERCENT_DELTA_CAP) return `<-${PERCENT_DELTA_CAP}%`;
  return formatPercentage(delta, 0, showSign);
}

/**
 * Format number with space separators for input display
 * 1000000 → "1 000 000"
 */
export function formatNumberWithSpaces(value: number | string): string {
  const strValue = (typeof value === 'number' ? toPlainNumberString(value) : value).replace(
    /\s/g,
    '',
  );
  if (!strValue || strValue === '0') return '';

  // Handle negative numbers
  const isNegative = strValue.startsWith('-');
  const absValue = isNegative ? strValue.slice(1) : strValue;

  // Split integer and decimal parts
  const [intPart, decPart] = absValue.split('.');

  // Format integer part with spaces
  const formatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  // Reconstruct the number
  let result = formatted;
  if (decPart !== undefined) {
    result = `${formatted}.${decPart}`;
  }

  return isNegative ? `-${result}` : result;
}

/**
 * Число без экспоненты: `String(0.00000001)` даёт «1e-8», а количество криптовалюты бывает таким.
 */
export function toPlainNumberString(value: number): string {
  const str = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(str);
  if (!match) return str;
  const [, sign, intPart, fracPart = '', exponent] = match;
  const digits = intPart + fracPart;
  const point = intPart.length + Number(exponent);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** В поле фиатной суммы до 3 знаков: хватает и копейкам, и валютам с тысячными долями. */
const FIAT_INPUT_DECIMALS = 3;

function isNonFiat(currency: string | null | undefined): boolean {
  return !!currency && !isFiatCurrencyCode(currency);
}

/** Сколько знаков после точки принимает поле суммы в этой валюте. */
export function inputDecimalsFor(currency: string | null | undefined): number {
  return isNonFiat(currency) ? NON_FIAT_DECIMALS : FIAT_INPUT_DECIMALS;
}

/** Расчётная сумма (по курсу, недостача, доля): фиат до копеек, криптовалюта до 8 знаков. */
export function roundAmount(value: number, currency: string | null | undefined): number {
  const factor = 10 ** (isNonFiat(currency) ? NON_FIAT_DECIMALS : 2);
  // `+ 0`: минус ноль от двоичного хвоста показался бы как «−0».
  return Math.round(value * factor) / factor + 0;
}

/** Целая часть суммы: больше 13 цифр не бывает, бэкенд принимает до 1 трлн. */
const MAX_INTEGER_DIGITS = 13;

/**
 * Где во вставленном тексте дробный разделитель (-1 — его нет). Есть и точка, и запятая — дробь
 * за последним; один знак повторён — это разряды; «1.200» в фиатном поле — тысяча двести.
 */
function pastedSeparatorIndex(cleaned: string, maxDecimals: number): number {
  const dot = cleaned.lastIndexOf('.');
  const comma = cleaned.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) return Math.max(dot, comma);
  if (dot < 0 && comma < 0) return -1;
  const separator = dot >= 0 ? '.' : ',';
  const first = cleaned.indexOf(separator);
  if (first !== cleaned.lastIndexOf(separator)) return -1;
  const digitsAfter = cleaned.length - first - 1;
  return digitsAfter === 3 && maxDecimals <= FIAT_INPUT_DECIMALS ? -1 : first;
}

/**
 * Строка поля суммы → десятичная строка с точкой: "1,5" → "1.5". Вставленный текст (сумма из
 * уведомления) разбирается эвристиками разрядов: "1.200.000,00" → "1200000".
 */
export function sanitizeCurrencyInput(
  value: string,
  maxDecimals = FIAT_INPUT_DECIMALS,
  options: { pasted?: boolean } = {},
): string {
  const cleaned = value.replace(/[^\d.,]/g, '');
  const separator = options.pasted
    ? pastedSeparatorIndex(cleaned, maxDecimals)
    : cleaned.search(/[.,]/);
  const integer = (separator >= 0 ? cleaned.slice(0, separator) : cleaned)
    .replace(/[.,]/g, '')
    .slice(0, MAX_INTEGER_DIGITS);
  if (separator < 0) return integer;

  const fraction = cleaned
    .slice(separator + 1)
    .replace(/[.,]/g, '')
    .slice(0, maxDecimals);
  // Копейки «,00» из уведомления ничего не значат, а при наборе точка в конце — ещё не дробь.
  if (options.pasted && /^0*$/.test(fraction)) return integer;
  return `${integer}.${fraction}`;
}

/** Текст вставлен или перетащен, а не набран: его `sanitizeCurrencyInput` разбирает как вставку. */
export function isPastedInput(event: Event): boolean {
  const { inputType } = event as InputEvent;
  return inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
}

/** Сумма, скрытая глазом в шапке. */
export const MASKED_AMOUNT = '••••';

/**
 * Format currency with optional masking for hidden balances
 * Replaces the repeated pattern: hidden ? '••••' : formatCurrency(...)
 */
export function formatMasked(
  amount: number,
  currencyCode: string,
  hidden: boolean,
  options?: Parameters<typeof formatCurrency>[2],
): string {
  if (hidden) return MASKED_AMOUNT;
  return formatCurrency(amount, currencyCode, options);
}
