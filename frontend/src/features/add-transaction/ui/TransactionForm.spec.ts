import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mockUser, renderWithProviders } from '@/test/test-utils';
import type { AccountWithBalances } from '@/entities/account';
import type { TransactionFormData } from '../model/useTransactionForm';
import TransactionForm from './TransactionForm.vue';

function account(id: string, balance: number, overrides: Partial<AccountWithBalances> = {}) {
  return {
    id,
    name: id,
    type: 'basic',
    color: '#3b82f6',
    credit_limit: null,
    balances: [{ currency: 'UZS', balance }],
    ...overrides,
  } as unknown as AccountWithBalances;
}

const creditCard = (balance: number, credit_limit: number | null) =>
  account('card', balance, { type: 'credit_card', credit_limit });

function form(overrides: Partial<TransactionFormData>): TransactionFormData {
  return {
    accountId: 'card',
    categoryId: '',
    amount: 100_000,
    currency: 'UZS',
    type: 'expense',
    description: '',
    date: Date.now(),
    toAccountId: null,
    toAmount: null,
    toCurrency: null,
    feeAmount: 0,
    feeType: 'fixed',
    secondPart: null,
    ...overrides,
  };
}

const transfer = (overrides: Partial<TransactionFormData> = {}) =>
  form({
    type: 'transfer',
    toAccountId: 'cash',
    toAmount: 100_000,
    toCurrency: 'UZS',
    ...overrides,
  });

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderForm(formData: TransactionFormData, accounts: AccountWithBalances[]) {
  wrapper = renderWithProviders(TransactionForm, {
    props: { formData, accounts, expenseCategories: [], incomeCategories: [] },
    provideAuth: { user: mockUser },
  });
  await flushPromises();
  return wrapper;
}

/** Строка под суммой: сколько останется или не хватает. */
const balanceLine = () => wrapper!.get('[role="status"]').text().replace(/\s+/g, ' ');

describe('TransactionForm — прогноз остатка', () => {
  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('перевод: комиссия уходит с того же счёта, поэтому её тоже не хватает', async () => {
    const accounts = [account('card', 100_500), account('cash', 0)];

    await renderForm(transfer({ feeAmount: 1000 }), accounts);
    expect(balanceLine()).toContain('Не хватает 500');

    await wrapper!.setProps({ formData: transfer({ feeAmount: 0.3, feeType: 'percent' }) });
    expect(balanceLine()).toContain('Останется 200');
  });

  it('кредитная карта: тратить можно весь лимит, доплачивать с другого счёта незачем', async () => {
    await renderForm(form({}), [creditCard(0, 10_000_000), account('cash', 500_000)]);

    expect(balanceLine()).toContain('Останется 9 900 000');
    expect(wrapper!.find('[data-testid="cover-shortfall"]').exists()).toBe(false);
  });

  it('кредитная карта: сверх лимита не хватает ровно разницы', async () => {
    await renderForm(form({}), [creditCard(-950_000, 1_000_000), account('cash', 500_000)]);

    expect(balanceLine()).toContain('Не хватает 50 000');
    await wrapper!.get('[data-testid="cover-shortfall"]').trigger('click');
    expect(
      wrapper!.emitted<[TransactionFormData]>('update:formData')!.at(-1)![0].secondPart,
    ).toEqual({ accountId: 'cash', amount: 50_000 });
  });

  it('кредитная карта без лимита: предела не знаем и не предупреждаем', async () => {
    await renderForm(form({}), [creditCard(-20_000, null)]);

    expect(balanceLine()).not.toContain('Не хватает');
  });

  it('долг: комиссия за перевод списывается сверх суммы, выключенная операция — ничего', async () => {
    await renderForm(form({ type: 'debt' }), [account('card', 100_500)]);
    await expect.poll(() => wrapper!.findComponent({ name: 'DebtPanel' }).exists()).toBe(true);
    const panel = wrapper!.findComponent({ name: 'DebtPanel' });

    panel.vm.$emit('balance-effect', { sign: 'minus', extraDebit: 1000 });
    await flushPromises();
    expect(balanceLine()).toContain('Не хватает 500');

    panel.vm.$emit('balance-effect', { sign: null, extraDebit: 0 });
    await flushPromises();
    expect(balanceLine()).toContain('Баланс 100 500');
  });
});
