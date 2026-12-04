import { beforeAll, describe, it, expect } from 'vitest';
import { registerCurrencySymbols } from '@/shared/lib/format/currency';
import {
  checkConversion,
  defaultGaveCurrency,
  convertibleBalances,
  marketQuantity,
  quickAmount,
  type ConversionCheckInput,
} from './conversionRules';

const usdt = { code: 'CG:TETHER', symbol: 'USDT' };
const btc = { code: 'CG:BITCOIN', symbol: 'BTC' };

beforeAll(() =>
  registerCurrencySymbols([
    ['CG:TETHER', 'USDT'],
    ['CG:BITCOIN', 'BTC'],
  ]),
);

const nbsp = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

function balance(currency: string, amount: number) {
  return { id: currency, account_id: 'acc-bn', currency, balance: amount, created_at: '' };
}

function conversion(overrides: Partial<ConversionCheckInput> = {}) {
  return checkConversion({
    sent: 10_000,
    gave: usdt,
    gaveUsdPrice: 1,
    received: 0.1,
    got: btc,
    gotUsdPrice: 100_000,
    available: 10_379.7,
    placeName: 'Binance',
    ...overrides,
  });
}

describe('convertibleBalances', () => {
  it('только монеты с остатком: фиат и пустые не отдаются', () => {
    const balances = [
      balance('UZS', 500_000),
      balance('CG:TETHER', 10),
      balance('CG:BITCOIN', 0),
      balance('CG:PEPE', -1),
    ];
    expect(convertibleBalances({ balances }).map((b) => b.currency)).toEqual(['CG:TETHER']);
  });
});

describe('defaultGaveCurrency', () => {
  const prices: Record<string, number | null> = { 'CG:TETHER': 1, 'CG:BITCOIN': 100_000 };
  const priceOf = (code: string) => prices[code] ?? null;

  it('монета с наибольшей стоимостью на счёте', () => {
    const balances = [balance('CG:TETHER', 50), balance('CG:BITCOIN', 0.01)];
    expect(defaultGaveCurrency(balances, priceOf)).toBe('CG:BITCOIN');
  });

  it('без курса хотя бы одной — первая по порядку', () => {
    const balances = [balance('CG:TETHER', 50), balance('CG:NOPRICE', 1e6)];
    expect(defaultGaveCurrency(balances, priceOf)).toBe('CG:TETHER');
  });

  it('монет нет — нечего отдать', () => {
    expect(defaultGaveCurrency([], priceOf)).toBeNull();
  });
});

describe('quickAmount', () => {
  it('«Всё» — ровно остаток, без округления', () => {
    expect(quickAmount(10_379.7, 1)).toBe(10_379.7);
    expect(quickAmount(0.12345678, 1)).toBe(0.12345678);
  });

  it('доли — вниз до 8 знаков и без хвоста двоичной дроби', () => {
    expect(quickAmount(10_379.7, 0.25)).toBe(2_594.925);
    expect(quickAmount(10_379.7, 0.5)).toBe(5_189.85);
    expect(quickAmount(0.00000003, 0.5)).toBe(0.00000001);
  });

  it('доля никогда не больше остатка', () => {
    for (const available of [0.1, 0.3, 1 / 3, 12_345.67891234, 7e-8]) {
      expect(quickAmount(available, 0.5)).toBeLessThanOrEqual(available / 2);
    }
  });

  it('пустой остаток — ноль', () => {
    expect(quickAmount(0, 0.5)).toBe(0);
  });
});

describe('marketQuantity', () => {
  it('по рыночному курсу, знаков — сколько стоит цент', () => {
    // 1 BTC = $100 000 → 7 знаков.
    expect(marketQuantity(10_000, 1, 100_000)).toBe(0.1);
    expect(marketQuantity(123.45, 1, 100_000)).toBe(0.0012345);
    // PEPE дешевле цента — целыми штуками.
    expect(marketQuantity(100, 1, 0.00001)).toBe(10_000_000);
  });

  it('пыль не превращается в ноль', () => {
    expect(marketQuantity(0.003, 1, 100_000)).toBe(0.00000003);
  });

  it('без курса или суммы — нечего подставить', () => {
    expect(marketQuantity(100, null, 100_000)).toBe(0);
    expect(marketQuantity(100, 1, null)).toBe(0);
    expect(marketQuantity(0, 1, 100_000)).toBe(0);
  });
});

describe('checkConversion', () => {
  it('курс за более дорогую монету, по рынку — можно записать', () => {
    const { seam, canSubmit } = conversion();
    expect(canSubmit).toBe(true);
    expect(seam.state).toBe('rate');
    expect(nbsp(seam.main)).toBe('1 BTC = 100 000 USDT');
    expect(seam.deviation).toMatchObject({ text: 'по рынку', tone: 'neutral' });
  });

  it('нельзя отдать больше, чем есть: остаток точный, всеми знаками', () => {
    const over = conversion({ sent: 10_379.71 });
    expect(over.canSubmit).toBe(false);
    expect(over.seam.state).toBe('error');
    expect(nbsp(over.seam.main)).toBe('На «Binance» только 10 379,7 USDT');
  });

  it('ровно остаток — можно, даже без вписанного «Получил» ошибки нет', () => {
    expect(conversion({ sent: 10_379.7 }).canSubmit).toBe(true);
    expect(conversion({ sent: 10_379.7, received: 0 }).seam.state).toBe('idle');
  });

  it('та же криптовалюта с двух сторон — ошибка, а не курс', () => {
    expect(conversion({ got: usdt, gotUsdPrice: 1 })).toMatchObject({
      seam: { state: 'error', main: 'Та же криптовалюта с двух сторон' },
      canSubmit: false,
    });
  });

  it('пока сумм нет — подсказка; без монеты — просьба выбрать', () => {
    expect(conversion({ sent: 0 })).toMatchObject({
      seam: { state: 'idle', main: 'Впишите, сколько отдали и получили' },
      canSubmit: false,
    });
    expect(conversion({ got: null }).seam.main).toBe('Выберите криптовалюту');
  });

  it('больше триллиона не записать', () => {
    expect(conversion({ received: 1e12 + 1 })).toMatchObject({
      seam: { state: 'error', main: 'Больше 1 трлн не записать' },
      canSubmit: false,
    });
  });

  it('получили в разы больше рынка — предупреждение, но записать можно', () => {
    const { seam, canSubmit } = conversion({ received: 1 });
    expect(canSubmit).toBe(true);
    expect(seam.deviation?.tone).toBe('warning');
  });
});
