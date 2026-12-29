import { describe, expect, it } from 'vitest';
import type { AccountWithBalances } from '@/entities/account';
import { balanceAfter, fitSecondPart, partSegments } from './secondPartAccounts';

function account(id: string, balance = 0, currency = 'UZS') {
  return {
    id,
    name: id,
    color: `#${id}`,
    balances: [{ currency, balance }],
  } as AccountWithBalances;
}

const card = account('card');
const cash = account('cash');

describe('fitSecondPart', () => {
  const part = { accountId: 'card', amount: 100 };

  it('подходящий счёт остаётся', () => {
    expect(fitSecondPart(part, [cash, card])).toBe(part);
  });

  it('вместо выбывшего счёта подставляет единственный оставшийся', () => {
    expect(fitSecondPart(part, [cash])).toEqual({ accountId: 'cash', amount: 100 });
  });

  it('из нескольких выбирает человек, сумма сохраняется', () => {
    expect(fitSecondPart(part, [cash, account('gold')])).toEqual({ accountId: null, amount: 100 });
  });

  it('платить со второго не с чего — второй части нет', () => {
    expect(fitSecondPart(part, [])).toBeNull();
  });
});

describe('balanceAfter', () => {
  it('меньше нуля, когда денег не хватает', () => {
    expect(balanceAfter(account('card', 500), 700, 'UZS')).toBe(-200);
  });

  it('не накапливает ошибку float-арифметики', () => {
    expect(balanceAfter(account('card', 0.3, 'USD'), 0.1, 'USD')).toBe(0.2);
  });
});

describe('partSegments', () => {
  it('подписывает счёт, который ещё не выбран', () => {
    const [first, second] = partSegments(card, undefined, { primaryAmount: 70, secondAmount: 30 });
    expect(first).toEqual({ label: 'card', amount: 70, color: '#card' });
    expect(second).toMatchObject({ label: 'Второй счёт', amount: 30 });
  });
});
