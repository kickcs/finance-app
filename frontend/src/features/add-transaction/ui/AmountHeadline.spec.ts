import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import type { AccountWithBalances } from '@/entities/account';
import type { BalanceForecast } from '@/entities/transaction';
import AmountHeadline from './AmountHeadline.vue';

function makeAccount(id: string, balance: number, currency = 'UZS'): AccountWithBalances {
  return {
    id,
    user_id: 'user-1',
    name: id,
    type: 'basic',
    icon: 'credit_card',
    color: '#64748b',
    created_at: '2025-01-01T00:00:00.000Z',
    balances: [{ id: `${id}-bal`, account_id: id, currency, balance, created_at: '2025-01-01' }],
  } as AccountWithBalances;
}

const short = (amount: number): BalanceForecast => ({
  label: 'Не хватает',
  amount,
  isShort: true,
});

function mountHeadline(props: Record<string, unknown> = {}) {
  return mount(AmountHeadline, {
    props: {
      amount: 100000,
      currency: 'UZS',
      currencySymbol: 'сўм',
      availableCurrencies: ['UZS'],
      isMultiCurrency: false,
      accounts: [makeAccount('acc-1', 60000), makeAccount('acc-2', 500000)],
      accountId: 'acc-1',
      accountName: 'Uzcard',
      forecast: short(40000),
      allowSecondPart: true,
      secondPart: null,
      ...props,
    },
    global: { stubs: { UIcon: true, AccountPopover: true } },
  });
}

const coverAction = (w: ReturnType<typeof mountHeadline>) =>
  w.find('[data-testid="cover-shortfall"]');

describe('AmountHeadline — «Доплатить с другого счёта»', () => {
  it('переносит ровно недостачу на второй счёт', async () => {
    const wrapper = mountHeadline();
    await coverAction(wrapper).trigger('click');
    expect(wrapper.emitted('update:secondPart')!.at(-1)).toEqual([
      { accountId: 'acc-2', amount: 40000 },
    ]);
  });

  it('не предлагает доплату, когда другого счёта нет', () => {
    const wrapper = mountHeadline({ accounts: [makeAccount('acc-1', 60000)] });
    expect(coverAction(wrapper).exists()).toBe(false);
  });

  it('не предлагает доплату с пустого счёта — первая часть вышла бы нулевой', () => {
    const wrapper = mountHeadline({ forecast: short(100000) });
    expect(coverAction(wrapper).exists()).toBe(false);
  });

  it('не предлагает доплату там, где второй счёт недоступен', () => {
    const wrapper = mountHeadline({ allowSecondPart: false });
    expect(coverAction(wrapper).exists()).toBe(false);
  });
});

const BTC = 'CG:BITCOIN';

describe('AmountHeadline — сумма в криптовалюте', () => {
  const typeAmount = async (w: ReturnType<typeof mountHeadline>, value: string) => {
    await w.find('[data-testid="amount-input"]').setValue(value);
    return w.emitted('update:amount')!.at(-1);
  };

  it('принимает 8 знаков после точки', async () => {
    const wrapper = mountHeadline({ currency: BTC, currencySymbol: 'BTC', amount: 0 });
    expect(await typeAmount(wrapper, '0.123456789')).toEqual([0.12345678]);
  });

  it('у фиата по-прежнему не больше 3 знаков', async () => {
    const wrapper = mountHeadline({ amount: 0 });
    expect(await typeAmount(wrapper, '1.23456')).toEqual([1.234]);
  });

  it('показывает мелкую сумму обычной записью, а не экспонентой', () => {
    const wrapper = mountHeadline({ currency: BTC, currencySymbol: 'BTC', amount: 0.00000005 });
    expect((wrapper.find('[data-testid="amount-input"]').element as HTMLInputElement).value).toBe(
      '0.00000005',
    );
  });

  it('доплата переносит недостачу без округления до копеек', async () => {
    const wrapper = mountHeadline({
      currency: BTC,
      currencySymbol: 'BTC',
      amount: 0.0123456,
      forecast: short(0.0023456),
      accounts: [makeAccount('acc-1', 0.01, BTC), makeAccount('acc-2', 1, BTC)],
    });
    await coverAction(wrapper).trigger('click');
    expect(wrapper.emitted('update:secondPart')!.at(-1)).toEqual([
      { accountId: 'acc-2', amount: 0.0023456 },
    ]);
  });
});
