import { balanceEffects } from './balance-effects';

describe('balanceEffects', () => {
  const row = {
    type: 'expense',
    accountId: 'acc-1',
    amount: 100,
    currency: 'USD',
    isDebtRelated: false,
    toAccountId: null,
    toAmount: null,
    toCurrency: null,
  };

  it.each([
    ['income', false, 100],
    ['expense', false, -100],
    ['expense', true, -100],
    ['adjustment', false, 100],
    ['adjustment', true, -100],
  ])('%s (isDebtRelated=%s) двигает один счёт на %s', (type, debt, delta) => {
    expect(balanceEffects({ ...row, type, isDebtRelated: debt })).toEqual([
      { accountId: 'acc-1', currency: 'USD', delta },
    ]);
  });

  it('перевод: источник теряет сумму, получатель получает сумму прихода в своей валюте', () => {
    expect(
      balanceEffects({
        ...row,
        type: 'transfer',
        toAccountId: 'acc-2',
        toAmount: 1_250_000,
        toCurrency: 'UZS',
      }),
    ).toEqual([
      { accountId: 'acc-1', currency: 'USD', delta: -100 },
      { accountId: 'acc-2', currency: 'UZS', delta: 1_250_000 },
    ]);
  });

  it('перевод без получателя двигает только источник', () => {
    expect(balanceEffects({ ...row, type: 'transfer' })).toEqual([
      { accountId: 'acc-1', currency: 'USD', delta: -100 },
    ]);
  });
});
