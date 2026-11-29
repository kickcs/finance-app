import { describe, it, expect } from 'vitest';
import type { Transaction } from '@/entities/transaction';
import { computeDayTotal } from './computeDayTotal';

const BTC = 'CG:BITCOIN';

/** Как настоящий `convert`: 1 USD = 12 000 UZS, код без курса возвращается как есть. */
const convert = (amount: number, from: string) => (from === 'USD' ? amount * 12_000 : amount);

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    user_id: 'user-1',
    account_id: 'acc-1',
    category_id: 'cat-groceries',
    amount: 0,
    currency: 'UZS',
    type: 'expense',
    description: null,
    date: '2026-11-29T12:00:00.000Z',
    created_at: '2026-11-29T12:00:00.000Z',
    is_debt_related: false,
    is_informational: false,
    debt_id: null,
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    returned_amount: 0,
    net_amount: overrides.amount ?? 0,
    has_debt_returns: false,
    payment_group_id: null,
    settlement_id: null,
    payment_sibling: null,
    usd_value: null,
    ...overrides,
  };
}

describe('computeDayTotal: криптовалюта', () => {
  it('крипто-расход считается по снимку в USD, а не как сумма в основной валюте', () => {
    const btcExpense = tx({ amount: 0.001, currency: BTC, usd_value: 95 });

    expect(computeDayTotal([btcExpense], 'UZS', convert)).toBe(-1_140_000);
  });

  it('частичный возврат уменьшает снимок в той же доле, что и сумму', () => {
    const halfReturned = tx({ amount: 0.002, net_amount: 0.0005, currency: BTC, usd_value: 200 });

    expect(computeDayTotal([halfReturned], 'UZS', convert)).toBe(-600_000);
  });

  it('без снимка крипта считается по живому курсу к USD', () => {
    const unvalued = tx({ amount: 0.001, currency: BTC, usd_value: null });
    const rates = new Map([[BTC, { usd_rate: 90_000 }]]);

    expect(computeDayTotal([unvalued], 'UZS', convert, rates)).toBe(-1_080_000);
  });

  it('строка из сохранённого кэша без поля снимка считается по курсу, а не даёт NaN', () => {
    const { usd_value: _omitted, ...cachedBeforeSnapshot } = tx({ amount: 0.001, currency: BTC });
    const rates = new Map([[BTC, { usd_rate: 90_000 }]]);

    expect(computeDayTotal([cachedBeforeSnapshot as Transaction], 'UZS', convert, rates)).toBe(
      -1_080_000,
    );
  });

  it('без снимка и без курса крипта в сумму дня не входит', () => {
    const groceries = tx({ amount: 50_000 });
    const unvalued = tx({ id: 'tx-2', amount: 0.001, currency: BTC, usd_value: null });
    const noRate = new Map([[BTC, { usd_rate: null }]]);

    expect(computeDayTotal([groceries, unvalued], 'UZS', convert, noRate)).toBe(-50_000);
    expect(computeDayTotal([groceries, unvalued], 'UZS', convert)).toBe(-50_000);
  });
});

describe('computeDayTotal: фиат', () => {
  it('фиат считается как раньше: своя валюта как есть, чужая через convert, net_amount у расхода', () => {
    const salary = tx({ amount: 500_000, type: 'income', category_id: 'cat-salary' });
    const usdLunch = tx({ id: 'tx-2', amount: 10, net_amount: 4, currency: 'USD' });
    const transfer = tx({ id: 'tx-3', amount: 70_000, type: 'transfer' });

    expect(computeDayTotal([salary, usdLunch, transfer], 'UZS', convert)).toBe(452_000);
  });
});
