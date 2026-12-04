import { describe, expect, it } from 'vitest';
import type { Transaction } from '@/shared/api/database.types';
import { accountDayTotal, dayTotalCurrency } from './dayTotal';

const ACC = 'acc-1';
const tx = (over: Partial<Transaction>): Transaction =>
  ({
    id: Math.random().toString(),
    type: 'expense',
    amount: 0,
    currency: 'UZS',
    account_id: ACC,
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    category_id: null,
    ...over,
  }) as Transaction;

describe('accountDayTotal', () => {
  it('доход минус расход в валюте итога', () => {
    const txs = [tx({ type: 'income', amount: 500 }), tx({ type: 'expense', amount: 200 })];
    expect(accountDayTotal(txs, ACC, 'UZS')).toBe(300);
  });

  it('входящий перевод прибавляет пришедшее, исходящий вычитает ушедшее', () => {
    const txs = [
      tx({ type: 'transfer', account_id: 'other', to_account_id: ACC, amount: 90, to_amount: 90 }),
      tx({ type: 'transfer', to_account_id: 'other', amount: 40, to_amount: 40 }),
    ];
    expect(accountDayTotal(txs, ACC, 'UZS')).toBe(50);
  });

  it('суммы в других валютах не складываются с суммами', () => {
    const txs = [
      tx({ type: 'income', amount: 1000 }),
      tx({
        type: 'transfer',
        account_id: 'card',
        to_account_id: ACC,
        amount: 1_300_000,
        to_amount: 100,
        to_currency: 'CG:TETHER',
      }),
    ];
    expect(accountDayTotal(txs, ACC, 'UZS')).toBe(1000);
  });

  it('в валюте итога ничего нет — null, а не ноль', () => {
    const conversion = tx({
      type: 'transfer',
      currency: 'CG:TETHER',
      amount: 50,
      to_account_id: ACC,
      to_amount: 0.0008,
      to_currency: 'CG:BITCOIN',
    });
    expect(accountDayTotal([conversion], ACC, 'UZS')).toBeNull();
  });

  it('конвертация внутри счёта учитывает обе стороны', () => {
    const conversion = tx({
      type: 'transfer',
      currency: 'USD',
      amount: 10,
      to_account_id: ACC,
      to_amount: 9,
      to_currency: 'USD',
    });
    expect(accountDayTotal([conversion], ACC, 'USD')).toBe(-1);
  });
});

describe('dayTotalCurrency', () => {
  it('у счёта с одним балансом — его валюта, иначе запасная', () => {
    expect(dayTotalCurrency([{ currency: 'CG:TETHER' }], 'UZS')).toBe('CG:TETHER');
    expect(dayTotalCurrency([{ currency: 'USD' }, { currency: 'UZS' }], 'UZS')).toBe('UZS');
    expect(dayTotalCurrency(undefined, 'UZS')).toBe('UZS');
  });
});
