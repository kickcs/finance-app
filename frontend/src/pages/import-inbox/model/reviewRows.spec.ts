import { describe, it, expect } from 'vitest';
import { reviewRows } from './reviewRows';

describe('reviewRows', () => {
  it('expense → счёт+категория+split, без TransferPanel', () => {
    expect(reviewRows('expense')).toEqual({
      account: true,
      category: true,
      transferPanel: false,
      split: true,
      date: true,
      cryptoTicket: false,
    });
  });

  it('income → счёт+категория, без split и TransferPanel', () => {
    expect(reviewRows('income')).toEqual({
      account: true,
      category: true,
      transferPanel: false,
      split: false,
      date: true,
      cryptoTicket: false,
    });
  });

  it('transfer → только TransferPanel', () => {
    expect(reviewRows('transfer')).toEqual({
      account: false,
      category: false,
      transferPanel: true,
      split: false,
      date: true,
      cryptoTicket: false,
    });
  });

  it('expense + debtAssigned=true → скрывает категорию и split, счёт остаётся', () => {
    expect(reviewRows('expense', true)).toEqual({
      account: true,
      category: false,
      transferPanel: false,
      split: false,
      date: true,
      cryptoTicket: false,
    });
  });

  it('income + debtAssigned=true → скрывает категорию, счёт остаётся', () => {
    expect(reviewRows('income', true)).toEqual({
      account: true,
      category: false,
      transferPanel: false,
      split: false,
      date: true,
      cryptoTicket: false,
    });
  });

  it('crypto → только билет: без счёта, категории, даты и split', () => {
    expect(reviewRows('crypto')).toEqual({
      account: false,
      category: false,
      transferPanel: false,
      split: false,
      date: false,
      cryptoTicket: true,
    });
  });
});
