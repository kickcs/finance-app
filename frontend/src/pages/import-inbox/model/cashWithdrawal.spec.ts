import { describe, expect, it } from 'vitest';
import type { AccountWithBalances } from '@/entities/account';
import { detectCashFee, findCashAccount } from './cashWithdrawal';

describe('detectCashFee', () => {
  it.each([
    [60_600, 'UZS', 600],
    [40_400, 'UZS', 400],
    [2_020_000, 'UZS', 20_000],
    [500_000, 'UZS', 0],
    [61_000, 'UZS', 0],
    [101, 'USD', 0],
    [0, 'UZS', 0],
  ])('%d %s → %d', (total, currency, fee) => {
    expect(detectCashFee(total, currency)).toBe(fee);
  });
});

describe('findCashAccount', () => {
  const account = (id: string, type: string) => ({ id, type }) as AccountWithBalances;
  const card = account('card', 'basic');
  const wallet = account('wallet', 'cash');

  it('счёт прошлого снятия важнее типа', () => {
    expect(findCashAccount([card, wallet], 'card')).toBe(card);
  });

  it('без истории — единственный счёт наличных, иначе надо спросить', () => {
    expect(findCashAccount([card, wallet], 'deleted')).toBe(wallet);
    expect(findCashAccount([card, wallet, account('safe', 'cash')], null)).toBeNull();
    expect(findCashAccount([card], null)).toBeNull();
  });
});
