import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { AccountWithBalances } from '@/entities/account';
import SecondAccount from './SecondAccount.vue';

const account = (id: string, balance: number, credit_limit: number | null = null) =>
  ({
    id,
    name: id,
    type: credit_limit ? 'credit_card' : 'basic',
    color: '#3b82f6',
    credit_limit,
    balances: [{ currency: 'UZS', balance }],
  }) as unknown as AccountWithBalances;

describe('SecondAccount — остатки после оплаты чека', () => {
  it('каждый счёт платит свою часть, у кредитной карты — из лимита', () => {
    const wrapper = mount(SecondAccount, {
      props: {
        primary: account('Uzcard', 50_000),
        candidates: [account('Кредитка', 0, 1_000_000)],
        total: 100_000,
        currency: 'UZS',
        modelValue: { accountId: 'Кредитка', amount: 40_000 },
      },
    });
    const text = wrapper.text().replace(/\s+/g, ' ');

    expect(text).toMatch(/Uzcard 60 000 ?, не хватает 10 000/);
    expect(text).toMatch(/Кредитка 40 000 ?, останется 960 000/);
  });
});
