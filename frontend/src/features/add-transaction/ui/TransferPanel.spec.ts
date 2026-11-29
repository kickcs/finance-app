import { describe, it, expect } from 'vitest';
import { renderWithProviders } from '@/test/test-utils';
import type { AccountWithBalances } from '@/entities/account';
import type { TransactionFormData } from '../model/useTransactionForm';
import TransferPanel from './TransferPanel.vue';

const BTC = 'CG:BITCOIN';
const USDT = 'CG:TETHER';

function account(id: string, ...currencies: string[]): AccountWithBalances {
  return {
    id,
    name: id,
    color: '#3b82f6',
    balances: currencies.map((currency) => ({ currency, balance: 0 })),
  } as unknown as AccountWithBalances;
}

function transfer(overrides: Partial<TransactionFormData>): TransactionFormData {
  return {
    accountId: 'a1',
    categoryId: '',
    amount: 0,
    currency: 'UZS',
    type: 'transfer',
    description: '',
    date: Date.now(),
    toAccountId: 'a2',
    toAmount: null,
    toCurrency: 'UZS',
    feeAmount: 0,
    feeType: 'fixed',
    secondPart: null,
    ...overrides,
  };
}

function mountPanel(formData: TransactionFormData, accounts: AccountWithBalances[]) {
  return renderWithProviders(TransferPanel, {
    props: { formData, accounts, userCurrency: 'UZS' },
    global: { stubs: { UIcon: true } },
  });
}

type Panel = ReturnType<typeof mountPanel>;

const hasFee = (w: Panel) => w.text().includes('Комиссия');
const receivedInput = (w: Panel) => w.find('input[aria-label="Сумма зачисления"]');
const lastFormData = (w: Panel) =>
  (w.emitted('update:formData')?.at(-1)?.[0] ?? null) as TransactionFormData | null;

describe('TransferPanel — комиссия и сумма зачисления', () => {
  it('фиатный перевод между счетами: комиссия есть, отдельной суммы зачисления нет', () => {
    const wrapper = mountPanel(transfer({ amount: 100_000, toAmount: 100_000 }), [
      account('a1', 'UZS'),
      account('a2', 'UZS'),
    ]);

    expect(hasFee(wrapper)).toBe(true);
    expect(receivedInput(wrapper).exists()).toBe(false);
  });

  it('перевод криптовалюты между счетами: вместо комиссии — сумма зачисления', async () => {
    const wrapper = mountPanel(
      transfer({ amount: 0.01, currency: BTC, toAmount: 0.01, toCurrency: BTC }),
      [account('a1', BTC), account('a2', BTC)],
    );

    expect(hasFee(wrapper)).toBe(false);
    await receivedInput(wrapper).setValue('0.0099');
    expect(lastFormData(wrapper)?.toAmount).toBe(0.0099);
  });

  it('конвертация внутри счёта со стейблкоином: комиссии нет', () => {
    const wrapper = mountPanel(
      transfer({
        amount: 1000,
        currency: USDT,
        toAccountId: 'a1',
        toAmount: 0.0105,
        toCurrency: BTC,
      }),
      [account('a1', USDT, BTC)],
    );

    expect(hasFee(wrapper)).toBe(false);
    expect(receivedInput(wrapper).exists()).toBe(true);
  });

  it('пополнение биржи из сумов в стейблкоин: комиссии нет', () => {
    const wrapper = mountPanel(transfer({ amount: 1_300_000, toAmount: 100, toCurrency: USDT }), [
      account('a1', 'UZS'),
      account('a2', USDT),
    ]);

    expect(hasFee(wrapper)).toBe(false);
  });

  it('курс к криптовалюте даёт сумму зачисления до 8 знаков', async () => {
    const wrapper = mountPanel(
      transfer({
        amount: 1000,
        currency: USDT,
        toAccountId: 'a1',
        toAmount: null,
        toCurrency: BTC,
      }),
      [account('a1', USDT, BTC)],
    );

    await wrapper.find('input[type="number"]').setValue('0.00001052');

    expect(lastFormData(wrapper)?.toAmount).toBe(0.01052);
  });

  it('сумма зачисления криптовалюты идёт за суммой списания, пока её не правили', async () => {
    const accounts = [account('a1', BTC), account('a2', BTC)];
    const wrapper = mountPanel(
      transfer({ amount: 0.01, currency: BTC, toAmount: 0.01, toCurrency: BTC }),
      accounts,
    );

    await wrapper.setProps({
      formData: transfer({ amount: 0.02, currency: BTC, toAmount: 0.01, toCurrency: BTC }),
    });
    expect(lastFormData(wrapper)?.toAmount).toBe(0.02);

    await receivedInput(wrapper).setValue('0.0199');
    await wrapper.setProps({
      formData: transfer({ amount: 0.03, currency: BTC, toAmount: 0.0199, toCurrency: BTC }),
    });
    expect(lastFormData(wrapper)?.toAmount).toBe(0.0199);
  });
});
