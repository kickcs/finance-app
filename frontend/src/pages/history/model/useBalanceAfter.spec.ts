import { describe, expect, it } from 'vitest';
import { computed, ref } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { Transaction } from '@/entities/transaction';
import { useBalanceAfter } from './useBalanceAfter';

const account = (id: string, balances: Record<string, number>) =>
  ({
    id,
    balances: Object.entries(balances).map(([currency, balance]) => ({ currency, balance })),
  }) as AccountWithBalances;

const row = (id: string, fields: Partial<Transaction> = {}) =>
  ({
    id,
    account_id: 'card',
    type: 'expense',
    amount: 100,
    currency: 'UZS',
    is_informational: false,
    is_debt_related: false,
    to_account_id: null,
    ...fields,
  }) as Transaction;

/** Остаток после каждой строки; строки — от новой к старой, как в ленте. */
function balancesAfter(accounts: AccountWithBalances[], rows: Transaction[], isFiltered = false) {
  const { getBalanceAfter } = useBalanceAfter(
    ref(accounts),
    computed(() => rows),
    computed(() => isFiltered),
  );
  return rows.map((tx) => getBalanceAfter(tx.id));
}

describe('useBalanceAfter', () => {
  it.each<[string, Partial<Transaction>, number]>([
    ['расход', { type: 'expense' }, 1100],
    ['доход', { type: 'income' }, 900],
    ['перевод', { type: 'transfer', to_account_id: 'cash', to_amount: 100 }, 1100],
    ['информационная запись остаток не двигает', { is_informational: true }, 1000],
    ['корректировка вверх', { type: 'adjustment' }, 900],
    ['корректировка вниз', { type: 'adjustment', is_debt_related: true }, 1100],
  ])('до операции: %s', (_name, fields, before) => {
    const rows = [row('new', fields), row('old')];
    expect(balancesAfter([account('card', { UZS: 1000 })], rows)).toEqual([1000, before]);
  });

  it('перевод с конвертацией возвращает получателю его остаток в его валюте', () => {
    const exchange = { to_account_id: 'usd', to_amount: 10, to_currency: 'USD' };
    const rows = [
      row('exchange', { type: 'transfer', ...exchange }),
      row('usd-old', { account_id: 'usd', currency: 'USD' }),
    ];
    const accounts = [account('card', { UZS: 1000 }), account('usd', { USD: 50 })];
    expect(balancesAfter(accounts, rows)).toEqual([1000, 40]);
  });

  it('хвост float в остаток не попадает', () => {
    const cents = { amount: 0.1, currency: 'USD' };
    const rows = [row('new', cents), row('old', cents)];
    expect(balancesAfter([account('card', { USD: 0.2 })], rows)).toEqual([0.2, 0.3]);
  });

  it('под фильтром и без счёта в списке остатка нет', () => {
    expect(balancesAfter([account('card', { UZS: 1000 })], [row('a')], true)).toEqual([undefined]);
    expect(balancesAfter([], [row('a')])).toEqual([undefined]);
  });
});
