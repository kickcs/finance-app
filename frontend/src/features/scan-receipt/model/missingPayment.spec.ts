import { describe, expect, it } from 'vitest';
import { findMissingPayment, secondPartProblem } from './missingPayment';
import type { Participant, ScanReceiptFormData } from './types';

const ANNA: Participant = { id: 'anna', name: 'Анна', color: '', isMe: false, paidById: null };

function form(over: Partial<ScanReceiptFormData> = {}): ScanReceiptFormData {
  return {
    accountId: 'card',
    categoryId: 'food',
    description: '',
    date: 0,
    createDebts: true,
    currency: 'UZS',
    secondPart: null,
    ...over,
  };
}

const find = (over: Partial<Parameters<typeof findMissingPayment>[0]> = {}) =>
  findMissingPayment({
    formData: form(),
    payer: null,
    myShareTotal: 100,
    totalAmount: 500,
    ...over,
  });

describe('findMissingPayment', () => {
  it('всё заполнено — ничего не просит', () => {
    expect(find()).toBeNull();
  });

  it.each([
    ['счёт', { formData: form({ accountId: null, categoryId: '' }) }, 'account'],
    ['категорию', { formData: form({ categoryId: '' }) }, 'category'],
    ['сумму чека', { totalAmount: 0 }, 'items'],
    ['свои позиции, если платил другой', { payer: ANNA, myShareTotal: 0 }, 'my-items'],
  ] as const)('просит %s', (_, state, target) => {
    expect(find(state)?.target).toBe(target);
  });

  it('чужая оплата записывает только долг: категория не нужна', () => {
    expect(find({ payer: ANNA, formData: form({ categoryId: '' }) })).toBeNull();
  });

  it('недописанный второй счёт ведёт к полю счёта', () => {
    const formData = form({ secondPart: { accountId: 'cash', amount: 500 } });
    expect(find({ formData })).toMatchObject({ hint: 'Сумма больше итога', target: 'account' });
  });
});

describe('secondPartProblem', () => {
  it.each([
    [null, 0, 'Выберите второй счёт'],
    ['card', 100, 'Выберите второй счёт'],
    ['cash', 0, 'Введите сумму'],
    ['cash', 500, 'Сумма больше итога'],
    ['cash', 499, null],
  ])('счёт %s, сумма %d → %s', (accountId, amount, problem) => {
    expect(secondPartProblem(form({ secondPart: { accountId, amount } }), 500)).toBe(problem);
  });
});
