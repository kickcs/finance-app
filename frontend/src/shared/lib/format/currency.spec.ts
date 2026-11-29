import { describe, it, expect } from 'vitest';
import {
  formatCurrency,
  isFiatCurrencyCode,
  getCurrencySymbol,
  getCurrencyLabel,
  formatPercentage,
  formatShare,
  formatPercentDelta,
  formatNumberWithSpaces,
  formatMasked,
  formatQuantityParts,
  registerCurrencySymbols,
  CURRENCIES,
} from './currency';

const NBSP = '\u00a0';

describe('formatCurrency', () => {
  it('суммы в сумах и долларах выглядят как раньше', () => {
    expect(formatCurrency(1234567.89, 'UZS')).toBe(`1${NBSP}234${NBSP}568${NBSP}UZS`);
    expect(formatCurrency(1234567.89, 'UZS', { showSymbol: false })).toBe(`1${NBSP}234${NBSP}568`);
    expect(formatCurrency(1234567.89, 'UZS', { compact: true })).toBe(`1,23${NBSP}млн${NBSP}UZS`);
    expect(formatCurrency(-50000, 'UZS', { showSign: true })).toBe(`-50${NBSP}000${NBSP}UZS`);
    expect(formatCurrency(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatCurrency(1234.5, 'USD', { showSymbol: false })).toBe('1,234.50');
    expect(formatCurrency(1234.567, 'USD', { compact: true, showSymbol: false })).toBe('1.23K');
    expect(formatCurrency(10, 'USD', { showSign: true })).toBe('+$10.00');
    expect(formatCurrency(99.9, 'EUR')).toBe(`99,90${NBSP}€`);
  });

  it('нефиатный код не выдаётся за доллар: число до 8 знаков и сам код', () => {
    expect(formatCurrency(0.12345678, 'BITCOIN')).toBe(`0,12345678${NBSP}BITCOIN`);
    expect(formatCurrency(1234.5, 'BITCOIN')).toBe(`1${NBSP}234,5${NBSP}BITCOIN`);
    expect(formatCurrency(2, 'BITCOIN')).toBe(`2${NBSP}BITCOIN`);
  });

  it('у нефиатного кода лишние знаки после восьмого округляются', () => {
    expect(formatCurrency(0.123456789, 'BITCOIN')).toBe(`0,12345679${NBSP}BITCOIN`);
  });

  it('нефиатный код уважает showSymbol, showSign и compact', () => {
    expect(formatCurrency(0.5, 'BITCOIN', { showSymbol: false })).toBe('0,5');
    expect(formatCurrency(0.5, 'BITCOIN', { showSign: true })).toBe(`+0,5${NBSP}BITCOIN`);
    expect(formatCurrency(0.000123456, 'BITCOIN', { compact: true })).toBe(
      `0,000123${NBSP}BITCOIN`,
    );
  });
});

describe('isFiatCurrencyCode', () => {
  it('фиат — код ISO из трёх букв, ключ криптовалюты — нет', () => {
    expect(isFiatCurrencyCode('UZS')).toBe(true);
    expect(isFiatCurrencyCode('BITCOIN')).toBe(false);
  });
});

describe('getCurrencySymbol', () => {
  it('returns symbol for known currency', () => {
    expect(getCurrencySymbol('USD')).toBe('$');
    expect(getCurrencySymbol('UZS')).toBe('сўм');
  });

  it('returns code for unknown currency', () => {
    expect(getCurrencySymbol('XYZ')).toBe('XYZ');
  });
});

describe('тикер криптовалюты', () => {
  it('ключ криптовалюты показывается тикером из справочника', () => {
    registerCurrencySymbols([['CG:THE-OPEN-NETWORK', 'TON']]);

    expect(getCurrencySymbol('CG:THE-OPEN-NETWORK')).toBe('TON');
    expect(formatCurrency(1.5, 'CG:THE-OPEN-NETWORK')).toBe(`1,5${NBSP}TON`);
  });

  it('в подписи валюты фиат остаётся кодом, криптовалюта — тикером', () => {
    registerCurrencySymbols([['CG:THE-OPEN-NETWORK', 'TON']]);

    expect(getCurrencyLabel('UZS')).toBe('UZS');
    expect(getCurrencyLabel('CG:THE-OPEN-NETWORK')).toBe('TON');
  });
});

describe('formatQuantityParts', () => {
  it('количество криптовалюты всегда с 8 знаками, хвостовые нули отдельно', () => {
    registerCurrencySymbols([['CG:BITCOIN', 'BTC']]);

    expect(formatQuantityParts(0.5, 'CG:BITCOIN')).toEqual({
      value: '0,5',
      trailingZeros: '0000000',
      symbol: 'BTC',
    });
    expect(formatQuantityParts(1234.12345678, 'CG:BITCOIN')).toEqual({
      value: `1${NBSP}234,12345678`,
      trailingZeros: '',
      symbol: 'BTC',
    });
    expect(formatQuantityParts(2, 'CG:BITCOIN')).toEqual({
      value: '2,',
      trailingZeros: '00000000',
      symbol: 'BTC',
    });
  });

  it('фиат выглядит как обычная сумма, без хвоста', () => {
    expect(formatQuantityParts(1234.5, 'USD')).toEqual({
      value: '$1,234.50',
      trailingZeros: '',
      symbol: '',
    });
  });
});

describe('formatPercentage', () => {
  it('formats percentage with default decimals', () => {
    expect(formatPercentage(5)).toBe('5,0%');
  });

  it('uses the same decimal separator as amounts', () => {
    expect(formatPercentage(29.7)).toBe('29,7%');
  });

  it('shows sign when requested', () => {
    expect(formatPercentage(5, 1, true)).toBe('+5,0%');
    expect(formatPercentage(-3, 1, true)).toBe('-3,0%');
  });
});

describe('formatShare', () => {
  it('rounds to whole percent', () => {
    expect(formatShare(29.7)).toBe('30%');
  });

  it('never shows a non-zero share as zero', () => {
    expect(formatShare(0.4)).toBe('<1%');
    expect(formatShare(0)).toBe('0%');
  });
});

describe('formatPercentDelta', () => {
  it('formats an ordinary change', () => {
    expect(formatPercentDelta(467)).toBe('467%');
    expect(formatPercentDelta(12, true)).toBe('+12%');
  });

  it('caps growth measured against an almost-empty period', () => {
    expect(formatPercentDelta(48154)).toBe('>999%');
    expect(formatPercentDelta(48154, true)).toBe('>999%');
    expect(formatPercentDelta(-48154)).toBe('<-999%');
  });
});

describe('formatNumberWithSpaces', () => {
  it('formats large numbers with spaces', () => {
    expect(formatNumberWithSpaces(1000000)).toBe('1 000 000');
  });

  it('мелкое количество не уходит в экспоненту', () => {
    expect(formatNumberWithSpaces(0.00000001)).toBe('0.00000001');
    expect(formatNumberWithSpaces(1234.00000005)).toBe('1 234.00000005');
  });

  it('returns empty string for zero', () => {
    expect(formatNumberWithSpaces(0)).toBe('');
  });
});

describe('formatMasked', () => {
  it('returns masked value when hidden', () => {
    expect(formatMasked(50000, 'UZS', true)).toBe('••••');
  });
});

describe('CURRENCIES', () => {
  it('contains expected currencies', () => {
    expect(Object.keys(CURRENCIES)).toContain('USD');
    expect(Object.keys(CURRENCIES)).toContain('UZS');
    expect(CURRENCIES.UZS.decimals).toBe(0);
  });
});
