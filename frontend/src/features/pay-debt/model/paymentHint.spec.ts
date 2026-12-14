import { describe, expect, it } from 'vitest';
import { makeDebt } from '@/test/fixtures/debt';
import { allocatePayment, buildPaymentHint } from './paymentHint';

// Intl ставит неразрывные пробелы между разрядами — сравниваем по обычным.
const hint = (...args: Parameters<typeof buildPaymentHint>) =>
  buildPaymentHint(...args).replace(/\s/g, ' ');

const tickets = makeDebt({
  id: 'a',
  description: 'На билеты',
  total_amount: 1_000_000,
  remaining_amount: 1_000_000,
  created_at: '2026-01-01T00:00:00.000Z',
});
const laptop = makeDebt({
  id: 'b',
  description: 'Ноутбук',
  total_amount: 2_400_000,
  remaining_amount: 1_900_000,
  created_at: '2026-02-01T00:00:00.000Z',
});
const phone = makeDebt({
  id: 'c',
  description: 'Телефон',
  total_amount: 500_000,
  remaining_amount: 500_000,
  created_at: '2026-03-01T00:00:00.000Z',
});

describe('allocatePayment', () => {
  it('гасит старые долги первыми, независимо от порядка на входе', () => {
    const rows = allocatePayment([laptop, tickets], 1_500_000);
    expect(rows.map((r) => [r.debt.id, r.paid, r.closes])).toEqual([
      ['a', 1_000_000, true],
      ['b', 500_000, false],
    ]);
  });
});

describe('buildPaymentHint', () => {
  const debts = [laptop, tickets];

  it('пустая сумма: куда пойдёт первый рубль', () => {
    expect(hint({ debts, amount: 0, direction: 'given' })).toBe('Пойдёт сначала в «На билеты»');
  });

  it('часть старшего долга: остаток по всем', () => {
    expect(hint({ debts, amount: 300_000, direction: 'given' })).toBe(
      'В «На билеты», останется 2 600 000',
    );
  });

  it('старший закрыт, следующий частично', () => {
    expect(hint({ debts, amount: 1_200_000, direction: 'given' })).toBe(
      'Закроет «На билеты», останется 1 700 000',
    );
  });

  it('два закрытых долга перечисляет, три и больше — считает', () => {
    expect(hint({ debts: [tickets, laptop, phone], amount: 3_000_000, direction: 'given' })).toBe(
      'Закроет «На билеты» и «Ноутбук», останется 400 000',
    );
    const fourth = makeDebt({ id: 'd', remaining_amount: 100, created_at: '2026-04-01T00:00:00Z' });
    expect(
      hint({ debts: [tickets, laptop, phone, fourth], amount: 3_400_000, direction: 'given' }),
    ).toBe('Закроет 3 долга, останется 100');
  });

  it('ровно весь остаток', () => {
    expect(hint({ debts, amount: 2_900_000, direction: 'given' })).toBe('Закроет все долги');
    expect(hint({ debts: [tickets], amount: 1_000_000, direction: 'given' })).toBe(
      'Это весь долг, он закроется',
    );
  });

  it('переплата: доходом у «вам должны», расходом у «вы должны»', () => {
    expect(hint({ debts, amount: 3_000_000, direction: 'given' })).toBe(
      'Лишние 100 000 запишутся доходом',
    );
    expect(hint({ debts, amount: 3_000_000, direction: 'taken' })).toBe(
      'Лишние 100 000 запишутся расходом',
    );
  });

  it('у отработки переплаты нет', () => {
    expect(hint({ debts, amount: 3_000_000, direction: 'given', byWork: true })).toBe(
      'Закроет все долги',
    );
  });

  it('один долг: остаток до и после', () => {
    expect(hint({ debts: [laptop], amount: 0, direction: 'given' })).toBe('Остаток 1 900 000');
    expect(hint({ debts: [laptop], amount: 400_000, direction: 'given' })).toBe(
      'Останется 1 500 000',
    );
  });

  it('приватный долг не выдаёт ни названия, ни сумм', () => {
    const secret = { ...laptop, is_private: true };
    const text = hint({ debts: [secret, tickets], amount: 300_000, direction: 'given' });
    expect(text).not.toContain('Ноутбук');
    expect(text).not.toMatch(/\d/);
  });
});
