import { beforeAll, describe, expect, it } from 'vitest';
import { registerCurrencySymbols } from '@/shared/lib/format/currency';
import {
  formatCoinQuantity,
  formatCoinQuantityExact,
  quantityDecimals,
  rateLine,
  type RateLine,
  type RateSide,
} from './amounts';

const NBSP = '\u00a0';
/** Неразрывные пробелы заменены обычными: иначе литералы ожиданий не прочитать. */
const plain = (value: string | undefined) => value?.replace(/\u00a0/g, ' ');
const plainDeviation = (line: RateLine | null) =>
  line?.deviation && {
    ...line.deviation,
    text: plain(line.deviation.text),
    short: plain(line.deviation.short),
  };

/** Сумов за доллар — для примера, как в макете. */
const UZS_PER_USD = 11990;
const PRICE = { BTC: 58564, USDT: 0.9994, PEPE: 0.0000089, ETH: 1616.14 };

const BTC = 'CG:BITCOIN';
const USDT = 'CG:TETHER';
const PEPE = 'CG:PEPE';

beforeAll(() => {
  registerCurrencySymbols([
    [BTC, 'BTC'],
    [USDT, 'USDT'],
    [PEPE, 'PEPE'],
  ]);
});

const uzs = (amount: number, usdPrice: number | null = 1 / UZS_PER_USD): RateSide => ({
  currency: 'UZS',
  amount,
  usdPrice,
});
const usd = (amount: number): RateSide => ({ currency: 'USD', amount, usdPrice: 1 });
const coin = (currency: string, amount: number, usdPrice: number | null): RateSide => ({
  currency,
  amount,
  usdPrice,
});

describe('quantityDecimals', () => {
  it('знаков столько, чтобы последний стоил около цента', () => {
    expect(quantityDecimals(PRICE.BTC)).toBe(7);
    expect(quantityDecimals(PRICE.ETH)).toBe(6);
    expect(quantityDecimals(PRICE.USDT)).toBe(2);
  });

  it('у монеты дешевле цента знаков нет', () => {
    expect(quantityDecimals(PRICE.PEPE)).toBe(0);
  });

  it('без цены — все 8 знаков', () => {
    expect(quantityDecimals(null)).toBe(8);
    expect(quantityDecimals(0)).toBe(8);
  });
});

describe('formatCoinQuantity', () => {
  it('округляет до цента по цене монеты', () => {
    expect(plain(formatCoinQuantity(0.17712341, 'BTC', PRICE.BTC))).toBe('0,1771234 BTC');
    expect(plain(formatCoinQuantity(99.6, 'USDT', PRICE.USDT))).toBe('99,6 USDT');
  });

  it('пыль не превращается в ноль: две значащие цифры', () => {
    expect(plain(formatCoinQuantity(0.00000123, 'USDT', PRICE.USDT))).toBe('0,0000012 USDT');
    expect(plain(formatCoinQuantity(0.000000001, 'USDT', PRICE.USDT))).toBe(
      'меньше 0,00000001 USDT',
    );
  });

  it('от миллиона штук компактно, если попросили', () => {
    expect(formatCoinQuantity(1.16e9, 'PEPE', PRICE.PEPE, { compact: true })).toBe(
      `1,16${NBSP}млрд${NBSP}PEPE`,
    );
    expect(plain(formatCoinQuantity(1.16e9, 'PEPE', PRICE.PEPE))).toBe('1 160 000 000 PEPE');
    expect(plain(formatCoinQuantity(999_999, 'PEPE', PRICE.PEPE, { compact: true }))).toBe(
      '999 999 PEPE',
    );
  });

  it('без курса — восемь знаков', () => {
    expect(plain(formatCoinQuantity(0.123456789, 'XYZ', null))).toBe('0,12345679 XYZ');
  });

  it('точное значение — все восемь знаков без хвостовых нулей', () => {
    expect(plain(formatCoinQuantityExact(0.17712345, 'BTC'))).toBe('0,17712345 BTC');
    expect(plain(formatCoinQuantityExact(2.5, 'BTC'))).toBe('2,5 BTC');
  });
});

describe('rateLine', () => {
  it('сумы → USDT: курс за монету, наценка P2P — нейтральной плашкой', () => {
    const line = rateLine(uzs(1_200_000), coin(USDT, 99.6, PRICE.USDT));
    expect(plain(line?.main)).toBe('1 USDT = 12 048 UZS');
    expect(line?.deviation).toEqual({ text: '+0,5% к рынку', short: '+0,5%', tone: 'neutral' });
  });

  it('сумы → BTC: крупный сум компактно', () => {
    const line = rateLine(uzs(125_000_000), coin(BTC, 0.17712345, PRICE.BTC));
    expect(plain(line?.main)).toBe('1 BTC = 705,72 млн UZS');
    expect(line?.deviation?.tone).toBe('neutral');
  });

  it('сумы → PEPE: дешёвая монета считается тысячами', () => {
    const line = rateLine(uzs(1_200_000), coin(PEPE, 11_200_000, PRICE.PEPE));
    expect(plain(line?.main)).toBe('1 000 PEPE = 107 UZS');
  });

  it('USDT → PEPE: база — более дорогая монета', () => {
    const line = rateLine(coin(USDT, 10_379.7, PRICE.USDT), coin(PEPE, 1.16e9, PRICE.PEPE));
    expect(plain(line?.main)).toBe('1 USDT = 111 757 PEPE');
    expect(line?.deviation?.short).toBe('+0,5%');
  });

  it('USD → PEPE: курс за лот в миллион', () => {
    const line = rateLine(usd(100), coin(PEPE, 11_000_000, PRICE.PEPE));
    expect(plain(line?.main)).toBe('1 млн PEPE = $9.09');
    expect(line?.deviation).toEqual({ text: '+2,1% к рынку', short: '+2,1%', tone: 'neutral' });
  });

  it('монета дороже другой: курс за неё, даже когда её отдали', () => {
    const line = rateLine(coin(BTC, 0.01, PRICE.BTC), coin(USDT, 585, PRICE.USDT));
    expect(plain(line?.main)).toBe('1 BTC = 58 500 USDT');
  });

  it('опечатка в 10 раз — предупреждение «дороже рынка»', () => {
    const line = rateLine(uzs(1_200_000), coin(USDT, 9.96, PRICE.USDT));
    expect(plainDeviation(line)).toEqual({
      text: 'в 10 раз дороже рынка',
      short: 'в 10 раз дороже',
      tone: 'warning',
    });
  });

  it('в разы дешевле рынка — тоже предупреждение', () => {
    const line = rateLine(uzs(1_200_000), coin(USDT, 250, PRICE.USDT));
    expect(plainDeviation(line)).toEqual({
      text: 'в 2,5 раза дешевле рынка',
      short: 'в 2,5 раза дешевле',
      tone: 'warning',
    });
  });

  it('получили больше, чем стоит отданное, — предупреждение', () => {
    const line = rateLine(uzs(1_200_000), coin(USDT, 102, PRICE.USDT));
    expect(line?.deviation).toEqual({
      text: '\u22121,8% к рынку',
      short: '\u22121,8%',
      tone: 'warning',
    });
  });

  it('совпадение с рынком до 0,05% — «по рынку»', () => {
    const line = rateLine(usd(100), coin(USDT, 100.06, PRICE.USDT));
    expect(line?.deviation).toEqual({ text: 'по рынку', short: 'по рынку', tone: 'neutral' });
  });

  it('без рыночной цены — только курс, без плашки', () => {
    expect(rateLine(uzs(1_200_000), coin(USDT, 99.6, null))?.deviation).toBeNull();
    expect(rateLine(uzs(1_200_000, null), coin(USDT, 99.6, PRICE.USDT))?.deviation).toBeNull();
    expect(plain(rateLine(uzs(1_200_000), coin(USDT, 99.6, null))?.main)).toBe(
      '1 USDT = 12 048 UZS',
    );
  });

  it('та же монета по обе стороны — не курс: комиссию сети считает вызывающий', () => {
    expect(rateLine(coin(USDT, 100, PRICE.USDT), coin(USDT, 99, PRICE.USDT))).toBeNull();
  });

  it('пустая сумма — курса нет', () => {
    expect(rateLine(uzs(0), coin(USDT, 99.6, PRICE.USDT))).toBeNull();
    expect(rateLine(uzs(1_200_000), coin(USDT, 0, PRICE.USDT))).toBeNull();
  });
});
