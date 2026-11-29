import { ValueObject } from '../base';

interface CurrencyProps {
  code: string;
}

const CURRENCY_CODE_MIN_LENGTH = 3;

/** Ключ криптовалюты выводится из id каталога и бывает длинным (ADR 0004). */
export const CURRENCY_CODE_MAX_LENGTH = 100;

/** Количество криптовалюты ведётся до 8 знаков (ADR 0002). */
export const CRYPTO_DECIMALS = 8;

const FIAT_DECIMALS_DEFAULT = 2;

/**
 * Фиат, у которого дробная часть не в 2 знака (ISO 4217). UZS здесь нет сознательно: банк
 * присылает суммы с тийинами, и остаток сверяется с банком по ним.
 */
const FIAT_DECIMALS: ReadonlyMap<string, number> = new Map([
  ...withDecimals(0, ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG']),
  ...withDecimals(0, ['RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']),
  ...withDecimals(3, ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']),
  ...withDecimals(4, ['CLF', 'UYW']),
]);

function withDecimals(decimals: number, codes: string[]): Array<[string, number]> {
  return codes.map((code) => [code, decimals]);
}

/** Код ISO 4217 — ровно три буквы; ключ криптовалюты никогда не имеет такой формы. */
const FIAT_CODE = /^[A-Z]{3}$/;

function normalizeCode(code: string): string {
  return code.toUpperCase().trim();
}

export function isFiatCurrencyCode(code: string): boolean {
  return FIAT_CODE.test(normalizeCode(code));
}

/** Сколько знаков после запятой у денег в этой валюте. */
export function currencyDecimals(code: string): number {
  const normalized = normalizeCode(code);
  if (!FIAT_CODE.test(normalized)) return CRYPTO_DECIMALS;
  return FIAT_DECIMALS.get(normalized) ?? FIAT_DECIMALS_DEFAULT;
}

/** Сумма, округлённая до точности валюты. */
export function roundToCurrency(amount: number, code: string): number {
  const factor = 10 ** currencyDecimals(code);
  return Math.round(amount * factor) / factor;
}

/**
 * Currency Value Object
 * Фиат — код ISO 4217, криптовалюта — ключ из id каталога.
 */
export class Currency extends ValueObject<CurrencyProps> {
  // Common currencies
  static readonly USD = new Currency({ code: 'USD' });
  static readonly EUR = new Currency({ code: 'EUR' });
  static readonly RUB = new Currency({ code: 'RUB' });
  static readonly UZS = new Currency({ code: 'UZS' });

  private constructor(props: CurrencyProps) {
    super(props);
  }

  static create(code: string): Currency {
    const normalizedCode = normalizeCode(code);

    if (
      normalizedCode.length < CURRENCY_CODE_MIN_LENGTH ||
      normalizedCode.length > CURRENCY_CODE_MAX_LENGTH
    ) {
      throw new Error(
        `Invalid currency code: ${code}. Must be ${CURRENCY_CODE_MIN_LENGTH} to ${CURRENCY_CODE_MAX_LENGTH} characters.`,
      );
    }

    return new Currency({ code: normalizedCode });
  }

  get code(): string {
    return this.props.code;
  }

  get isFiat(): boolean {
    return isFiatCurrencyCode(this.props.code);
  }

  get decimals(): number {
    return currencyDecimals(this.props.code);
  }

  round(amount: number): number {
    return roundToCurrency(amount, this.props.code);
  }

  toString(): string {
    return this.props.code;
  }
}
