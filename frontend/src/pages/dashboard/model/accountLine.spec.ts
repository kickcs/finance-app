import { describe, it, expect } from 'vitest';
import type { AccountWithBalances } from '@/entities/account/model/types';
import { describeAccountLine } from './accountLine';

function account(
  balances: { currency: string; balance: number }[],
  over: Partial<AccountWithBalances> = {},
): AccountWithBalances {
  return {
    id: 'a1',
    name: 'HUMO',
    type: 'basic',
    credit_limit: null,
    balances,
    ...over,
  } as AccountWithBalances;
}

const opts = { currency: 'UZS', value: null, hidden: false };

describe('describeAccountLine', () => {
  it('сумма в валюте пользователя идёт без символа', () => {
    const line = describeAccountLine(account([{ currency: 'UZS', balance: 4_900_000 }]), opts);
    expect(line.amount.replace(/\s/g, ' ')).toBe('4 900 000');
    expect(line).toMatchObject({ meta: null, isCardDebt: false });
  });

  it('у счёта в другой валюте символ остаётся', () => {
    const line = describeAccountLine(account([{ currency: 'USD', balance: 120 }]), opts);
    expect(line.amount).toContain('$');
  });

  it('кредитка с долгом: сумма долга с минусом и подпись', () => {
    const line = describeAccountLine(
      account([{ currency: 'UZS', balance: -1_100_000 }], {
        type: 'credit_card',
        credit_limit: 5_000_000,
      }),
      opts,
    );
    expect(line.isCardDebt).toBe(true);
    expect(line.meta).toBe('долг по карте');
    expect(line.amount).toMatch(/^[-−]1\s100\s000$/);
  });

  it('кредитка без долга выглядит как обычный счёт', () => {
    const line = describeAccountLine(
      account([{ currency: 'UZS', balance: 200_000 }], { type: 'credit_card' }),
      opts,
    );
    expect(line).toMatchObject({ isCardDebt: false, meta: null });
  });

  it('скрытые суммы маскируются, долг по карте всё равно отмечен', () => {
    const card = describeAccountLine(
      account([{ currency: 'UZS', balance: -500 }], { type: 'credit_card' }),
      { ...opts, hidden: true },
    );
    expect(card).toMatchObject({ amount: '••••', isCardDebt: true });

    const plain = describeAccountLine(account([{ currency: 'UZS', balance: 500 }]), {
      ...opts,
      hidden: true,
    });
    expect(plain.amount).toBe('••••');
  });

  it('мультивалютный счёт: сумма в валюте пользователя и число остальных валют', () => {
    const line = describeAccountLine(
      account([
        { currency: 'USD', balance: 100 },
        { currency: 'UZS', balance: 300_000 },
        { currency: 'EUR', balance: 5 },
      ]),
      opts,
    );
    expect(line.amount.replace(/\s/g, ' ')).toBe('300 000');
    expect(line.meta).toBe('+2 валюты');
  });

  it('криптосчёт с курсом показывает стоимость в валюте пользователя', () => {
    const line = describeAccountLine(account([{ currency: 'btc', balance: 0.01 }]), {
      ...opts,
      value: 7_800_000,
    });
    expect(line.amount.replace(/\s/g, ' ')).toBe('7 800 000');
  });
});
