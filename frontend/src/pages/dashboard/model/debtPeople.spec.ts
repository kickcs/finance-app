import { describe, it, expect } from 'vitest';
import type { Debt } from '@/entities/debt/model/types';
import { summarizeDebtPeople } from './debtPeople';

const identity = (amount: number) => amount;

let seq = 0;
function makeDebt(over: Partial<Debt> = {}): Debt {
  seq += 1;
  return {
    id: `d${seq}`,
    user_id: 'u1',
    name: 'Долг',
    total_amount: 1000,
    remaining_amount: 1000,
    monthly_payment: null,
    next_payment_date: null,
    created_at: '2026-07-01T00:00:00.000Z',
    debt_type: 'given',
    person_name: 'Азиз',
    account_id: 'acc-1',
    transaction_id: null,
    close_transaction_id: null,
    is_closed: false,
    currency: 'UZS',
    source_transaction_id: null,
    description: null,
    closed_at: null,
    forgiven_amount: 0,
    is_private: false,
    fee_amount: 0,
    fee_transaction_id: null,
    ...over,
  };
}

describe('summarizeDebtPeople', () => {
  it('сводит долги одного человека в одну сторону', () => {
    const people = summarizeDebtPeople(
      [
        makeDebt({ person_name: 'Сардор', total_amount: 600, remaining_amount: 600 }),
        makeDebt({ person_name: 'Сардор', total_amount: 400, remaining_amount: 200 }),
      ],
      identity,
    );

    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ personName: 'Сардор', direction: 'given', remaining: 800 });
    expect(people[0].debts).toHaveLength(2);
  });

  it('имя в другом регистре не заводит второе кольцо', () => {
    const people = summarizeDebtPeople(
      [
        makeDebt({ person_name: 'Иван', remaining_amount: 300 }),
        makeDebt({ person_name: ' иван', remaining_amount: 200 }),
      ],
      identity,
    );

    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ personName: 'Иван', remaining: 500 });
  });

  it('человек с долгами в обе стороны попадает в оба ряда', () => {
    const people = summarizeDebtPeople(
      [
        makeDebt({ person_name: 'Камола', debt_type: 'given' }),
        makeDebt({ person_name: 'Камола', debt_type: 'taken' }),
      ],
      identity,
    );

    expect(people.map((p) => p.direction)).toEqual(['given', 'taken']);
    expect(new Set(people.map((p) => p.key)).size).toBe(2);
  });

  it('сначала «вам должны», внутри стороны — по убыванию остатка', () => {
    const people = summarizeDebtPeople(
      [
        makeDebt({ person_name: 'Бахтиёр', debt_type: 'taken', remaining_amount: 900 }),
        makeDebt({ person_name: 'Нигора', remaining_amount: 300 }),
        makeDebt({ person_name: 'Сардор', remaining_amount: 800 }),
        makeDebt({ person_name: 'Дилшод', debt_type: 'taken', remaining_amount: 950 }),
      ],
      identity,
    );

    expect(people.map((p) => p.personName)).toEqual(['Сардор', 'Нигора', 'Дилшод', 'Бахтиёр']);
  });

  it('кольцо считает только возвращённое, прощённое не в счёт', () => {
    const [person] = summarizeDebtPeople(
      [makeDebt({ total_amount: 1000, remaining_amount: 500, forgiven_amount: 200 })],
      identity,
    );

    expect(person.repaid).toBeCloseTo(0.3);
  });

  it('целиком прощённый остаток не закрашивает кольцо', () => {
    const [person] = summarizeDebtPeople(
      [makeDebt({ total_amount: 1000, remaining_amount: 400, forgiven_amount: 600 })],
      identity,
    );

    expect(person.repaid).toBe(0);
  });

  it('долги в разных валютах сводятся в валюту пользователя', () => {
    const toUzs = (amount: number, currency: string) =>
      currency === 'USD' ? amount * 12_000 : amount;
    const [person] = summarizeDebtPeople(
      [
        makeDebt({ currency: 'USD', total_amount: 100, remaining_amount: 50 }),
        makeDebt({ currency: 'UZS', total_amount: 1_200_000, remaining_amount: 1_200_000 }),
      ],
      toUzs,
    );

    expect(person.remaining).toBe(1_800_000);
    expect(person.repaid).toBeCloseTo(600_000 / 2_400_000);
  });

  it('закрытые долги не попадают в ряд', () => {
    expect(summarizeDebtPeople([makeDebt({ is_closed: true })], identity)).toEqual([]);
  });
});
