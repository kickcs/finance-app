import { describe, expect, it } from 'vitest';
import type { AccountWithBalances } from '@/shared/api/database.types';
import {
  balanceChanges,
  forecastBalance,
  spendableBalance,
  transferFee,
  type OperationMoney,
} from './operationBalance';

const BTC = 'CG:BITCOIN';

function account(
  balances: Record<string, number>,
  overrides: Partial<AccountWithBalances> = {},
): AccountWithBalances {
  return {
    id: 'card',
    type: 'basic',
    credit_limit: null,
    balances: Object.entries(balances).map(([currency, balance]) => ({ currency, balance })),
    ...overrides,
  } as unknown as AccountWithBalances;
}

const creditCard = (balances: Record<string, number>, credit_limit: number | null) =>
  account(balances, { type: 'credit_card', credit_limit });

const expense = (overrides: Partial<OperationMoney> = {}): OperationMoney => ({
  type: 'expense',
  accountId: 'card',
  amount: 100_000,
  currency: 'UZS',
  ...overrides,
});

const transfer = (overrides: Partial<OperationMoney> = {}) =>
  expense({
    type: 'transfer',
    toAccountId: 'cash',
    toAmount: 100_000,
    toCurrency: 'UZS',
    ...overrides,
  });

describe('balanceChanges — что операция сделает со счетами', () => {
  it.each<[string, OperationMoney, [string, string, number][]]>([
    ['расход списывает', expense(), [['card', 'UZS', -100_000]]],
    ['доход пополняет', expense({ type: 'income' }), [['card', 'UZS', 100_000]]],
    [
      'расход с двух счетов: каждый платит свою часть',
      expense({ secondPart: { accountId: 'cash', amount: 40_000 } }),
      [
        ['card', 'UZS', -60_000],
        ['cash', 'UZS', -40_000],
      ],
    ],
    [
      'доход на два счёта',
      expense({ type: 'income', secondPart: { accountId: 'cash', amount: 40_000 } }),
      [
        ['card', 'UZS', 60_000],
        ['cash', 'UZS', 40_000],
      ],
    ],
    [
      'второй счёт ещё не выбран: первый платит остальное',
      expense({ secondPart: { accountId: null, amount: 40_000 } }),
      [['card', 'UZS', -60_000]],
    ],
    [
      'части в криптовалюте — без округления до копеек',
      expense({ amount: 0.025, currency: BTC, secondPart: { accountId: 'cash', amount: 0.013 } }),
      [
        ['card', BTC, -0.012],
        ['cash', BTC, -0.013],
      ],
    ],
    [
      'перевод: комиссия уходит сверх суммы, зачисляется без неё',
      transfer({ feeAmount: 1000 }),
      [
        ['card', 'UZS', -101_000],
        ['cash', 'UZS', 100_000],
      ],
    ],
    [
      'перевод с комиссией в процентах',
      transfer({ feeAmount: 0.3, feeType: 'percent' }),
      [
        ['card', 'UZS', -100_300],
        ['cash', 'UZS', 100_000],
      ],
    ],
    [
      'конвертация внутри счёта двигает обе валюты',
      transfer({ toAccountId: 'card', toAmount: 8, toCurrency: 'USD' }),
      [
        ['card', 'UZS', -100_000],
        ['card', 'USD', 8],
      ],
    ],
    [
      'криптовалютный перевод: комиссии нет, даже если она осталась в форме',
      transfer({ amount: 0.01, currency: BTC, toAmount: 0.0099, toCurrency: BTC, feeAmount: 1 }),
      [
        ['card', BTC, -0.01],
        ['cash', BTC, 0.0099],
      ],
    ],
    [
      'оставшаяся от перевода комиссия расход не увеличивает',
      expense({ feeAmount: 1000 }),
      [['card', 'UZS', -100_000]],
    ],
    ['сумма не введена', transfer({ amount: 0, toAmount: 0, feeAmount: 1000 }), []],
    ['счёт не выбран', expense({ accountId: null }), []],
  ])('%s', (_name, money, expected) => {
    expect(balanceChanges(money).map((c) => [c.accountId, c.currency, c.delta])).toEqual(expected);
  });
});

describe('transferFee', () => {
  it('процент округляется по валюте списания', () => {
    expect(
      transferFee(transfer({ amount: 33.33, currency: 'USD', feeAmount: 1, feeType: 'percent' })),
    ).toBe(0.33);
  });
});

describe('forecastBalance — хватит ли денег', () => {
  const forecast = (acc: AccountWithBalances, money: OperationMoney) => {
    const { label, amount } = forecastBalance(acc, money.currency, balanceChanges(money));
    return `${label} ${amount}`;
  };

  it.each<[string, AccountWithBalances, OperationMoney, string]>([
    ['расход в пределах остатка', account({ UZS: 150_000 }), expense(), 'Останется 50000'],
    ['ровно весь остаток', account({ UZS: 100_000 }), expense(), 'Останется 0'],
    ['расход сверх остатка', account({ UZS: 70_000 }), expense(), 'Не хватает 30000'],
    [
      'перевод: не хватает на комиссию',
      account({ UZS: 100_500 }),
      transfer({ feeAmount: 1000 }),
      'Не хватает 500',
    ],
    [
      'доход не списывает, даже если он больше остатка',
      account({ UZS: 500 }),
      expense({ type: 'income' }),
      'Станет 100500',
    ],
    [
      'с двух счетов: первому хватает на его часть',
      account({ UZS: 70_000 }),
      expense({ secondPart: { accountId: 'cash', amount: 40_000 } }),
      'Останется 10000',
    ],
    [
      'кредитка с лимитом: тратится лимит',
      creditCard({ UZS: 0 }, 10_000_000),
      expense(),
      'Останется 9900000',
    ],
    [
      'кредитка: часть лимита уже занята',
      creditCard({ UZS: -950_000 }, 1_000_000),
      expense(),
      'Не хватает 50000',
    ],
    [
      'доход на кредитку: меняется её баланс, а не лимит',
      creditCard({ UZS: -400_000 }, 10_000_000),
      expense({ type: 'income' }),
      'Станет -300000',
    ],
    [
      'кредитка без лимита: предела не знаем, не предупреждаем',
      creditCard({ UZS: 0 }, null),
      expense(),
      'Станет -100000',
    ],
    [
      'валюта кредитки, к которой лимит не относится, — тоже без предупреждения',
      creditCard({ UZS: 0, USD: 0 }, 10_000_000),
      expense({ amount: 50, currency: 'USD' }),
      'Станет -50',
    ],
    [
      'хвост float в остаток не попадает',
      account({ USD: 0.3 }),
      expense({ amount: 0.1, currency: 'USD' }),
      'Останется 0.2',
    ],
    ['сумма не введена', account({ UZS: 500 }), expense({ amount: 0 }), 'Баланс 500'],
    [
      'кредитка, сумма не введена',
      creditCard({ UZS: -300 }, 1000),
      expense({ amount: 0 }),
      'Доступно 700',
    ],
  ])('%s', (_name, acc, money, expected) => {
    expect(forecast(acc, money)).toBe(expected);
  });

  it('предупреждает только о нехватке', () => {
    const short = forecastBalance(account({ UZS: 1 }), 'UZS', balanceChanges(expense()));
    const enough = forecastBalance(creditCard({ UZS: 0 }, null), 'UZS', balanceChanges(expense()));
    expect([short.isShort, enough.isShort]).toEqual([true, false]);
  });
});

describe('spendableBalance', () => {
  it('у счёта без этой валюты — ноль, у кредитки без лимита предела нет', () => {
    expect(spendableBalance(account({ UZS: 500 }), 'USD')).toBe(0);
    expect(spendableBalance(creditCard({ UZS: -300 }, 1000), 'UZS')).toBe(700);
    expect(spendableBalance(creditCard({ UZS: -300 }, null), 'UZS')).toBeNull();
  });
});
