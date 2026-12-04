import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import type { Transaction } from '../model/types';
import TransactionItem from './TransactionItem.vue';

const transfer = (description: string | null): Transaction => ({
  id: 'tx-1',
  user_id: 'user-1',
  account_id: 'acc-1',
  category_id: 'transfer',
  amount: 50000,
  currency: 'UZS',
  type: 'transfer',
  description,
  date: '2026-10-30T12:00:00.000Z',
  created_at: '2026-10-30T12:00:00.000Z',
  is_debt_related: false,
  is_informational: false,
  debt_id: null,
  to_account_id: 'acc-2',
  to_amount: 50000,
  to_currency: 'UZS',
  payment_group_id: null,
  settlement_id: null,
  usd_value: null,
  payment_sibling: null,
  returned_amount: 0,
  net_amount: 50000,
  has_debt_returns: false,
});

describe('TransactionItem', () => {
  it('перевод на тот же счёт в другой валюте подписан как обмен, а не «Счёт → Счёт»', () => {
    const w = mount(TransactionItem, {
      props: {
        transaction: {
          ...transfer(null),
          currency: 'USD',
          to_account_id: 'acc-1',
          to_currency: 'EUR',
          to_amount: 46,
        },
        accountName: 'Кошелёк',
        toAccountName: 'Кошелёк',
      },
    });

    expect(w.text()).toContain('Обмен');
    expect(w.text()).toContain('USD → EUR · Кошелёк');
    expect(w.text()).not.toContain('Кошелёк → Кошелёк');
  });

  it('обмен со страницы счёта показывает обе стороны без знака «+»', () => {
    const w = mount(TransactionItem, {
      props: {
        transaction: {
          ...transfer(null),
          currency: 'USD',
          amount: 50,
          to_account_id: 'acc-1',
          to_currency: 'EUR',
          to_amount: 46,
        },
        viewingAccountId: 'acc-1',
      },
    });

    expect(w.text()).not.toContain('+');
    expect(w.text()).toContain('→');
    expect(w.text()).toContain('$50 → 46');
  });

  it('у перевода рядом со счетами виден комментарий с тегами', () => {
    const w = mount(TransactionItem, {
      props: {
        transaction: transfer('Вклад #депозит'),
        accountName: 'Карта',
        toAccountName: 'Вклад',
      },
    });

    expect(w.text()).toContain('Карта → Вклад');
    expect(w.text()).toContain('Вклад #депозит');
  });

  it('перевод без комментария показывает только счета', () => {
    const w = mount(TransactionItem, {
      props: { transaction: transfer(null), accountName: 'Карта', toAccountName: 'Вклад' },
    });

    expect(w.text()).toContain('Карта → Вклад');
    expect(w.text()).not.toContain('·');
  });

  it('начальная позиция подписана своей категорией и пополняет счёт', () => {
    const w = mount(TransactionItem, {
      props: {
        transaction: {
          ...transfer(null),
          category_id: 'opening_position',
          type: 'adjustment',
          amount: 0.5,
          currency: 'USD',
          to_account_id: null,
          to_amount: null,
          to_currency: null,
        },
        accountName: 'Binance',
      },
    });

    expect(w.text()).toContain('Начальная позиция');
    expect(w.text()).toContain('+');
  });
});
