import { BalanceHistory } from './balance-history';
import type { BalanceAffectingRow } from './balance-effects';

const row = (date: string, fields: Partial<BalanceAffectingRow>) => ({
  type: 'expense',
  accountId: 'card',
  amount: 100,
  currency: 'UZS',
  isDebtRelated: false,
  toAccountId: null,
  toAmount: null,
  toCurrency: null,
  date: new Date(date),
  ...fields,
});

const history = (...rows: ReturnType<typeof row>[]) =>
  new BalanceHistory(1000, 'card', 'UZS', rows);

describe('BalanceHistory', () => {
  const noon = new Date('2026-12-10T12:00:00Z');

  it('снимает операции позже момента и оставляет сделанные ровно в него', () => {
    const balance = history(
      row('2026-12-10T12:00:00Z', { amount: 7 }),
      row('2026-12-10T12:01:00Z', { amount: 100 }),
      row('2026-12-11T09:00:00Z', { type: 'income', amount: 30 }),
    );
    expect(balance.at(noon)).toBe(1070);
    expect(balance.after(noon)).toEqual([
      { at: new Date('2026-12-10T12:01:00Z'), delta: -100 },
      { at: new Date('2026-12-11T09:00:00Z'), delta: 30 },
    ]);
  });

  it('у перевода берёт только сторону этого счёта', () => {
    const outgoing = row('2026-12-11T09:00:00Z', {
      type: 'transfer',
      toAccountId: 'cash',
      toAmount: 90,
      toCurrency: 'UZS',
    });
    const incoming = row('2026-12-11T10:00:00Z', {
      type: 'transfer',
      accountId: 'cash',
      toAccountId: 'card',
      toAmount: 40,
      toCurrency: 'UZS',
    });
    expect(history(outgoing).at(noon)).toBe(1100);
    expect(history(incoming).at(noon)).toBe(960);
  });

  it('корректировку снимает по её знаку, другую валюту не трогает', () => {
    expect(
      history(
        row('2026-12-11T09:00:00Z', { type: 'adjustment', isDebtRelated: true, amount: 5 }),
        row('2026-12-11T09:00:00Z', { type: 'adjustment', amount: 1 }),
        row('2026-12-11T09:00:00Z', { currency: 'USD' }),
      ).at(noon),
    ).toBe(1004);
  });

  it('не копит погрешность дробных сумм', () => {
    expect(
      history(
        row('2026-12-11T09:00:00Z', { amount: 0.1 }),
        row('2026-12-11T09:00:00Z', { amount: 0.2 }),
      ).at(noon),
    ).toBe(1000.3);
  });
});
