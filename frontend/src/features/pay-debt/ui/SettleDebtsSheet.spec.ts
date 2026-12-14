import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders, mockUser } from '@/test/test-utils';
import { makeDebt } from '@/test/fixtures/debt';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import type { AccountWithBalances } from '@/entities/account';
import SettleDebtsSheet from './SettleDebtsSheet.vue';

/** Портал vaul в jsdom не нужен: заглушка держит содержимое, пока шторка открыта. */
const OverlayStub = {
  name: 'UOverlay',
  props: ['modelValue', 'title', 'desktop', 'maxHeight', 'fill'],
  template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>',
};

const account = (id: string, name: string): AccountWithBalances => ({
  id,
  user_id: mockUser.id,
  name,
  icon: 'account_balance_wallet',
  color: '#10b981',
  type: 'basic',
  order: 0,
  created_at: '2025-01-01T00:00:00.000Z',
  credit_limit: null,
  grace_period_days: null,
  billing_day: null,
  total_amount: null,
  interest_rate: null,
  monthly_payment: null,
  start_date: null,
  end_date: null,
  maturity_date: null,
  is_replenishable: null,
  is_withdrawable: null,
  balances: [{ id: `bal-${id}`, account_id: id, currency: 'UZS', balance: 0, created_at: '' }],
});

const accounts = [account('acc-1', 'Основной'), account('acc-2', 'Карта')];

const tickets = makeDebt({
  id: 'a',
  person_name: 'Ахмед',
  description: 'На билеты',
  total_amount: 1_000_000,
  remaining_amount: 1_000_000,
  created_at: '2026-01-01T00:00:00.000Z',
});
const laptop = makeDebt({
  id: 'b',
  person_name: 'Ахмед',
  description: 'Ноутбук',
  total_amount: 2_400_000,
  remaining_amount: 1_900_000,
  created_at: '2026-02-01T00:00:00.000Z',
});

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function open(props: Record<string, unknown> = {}) {
  wrapper = renderWithProviders(SettleDebtsSheet, {
    provideAuth: { user: mockUser },
    attachTo: document.body,
    props: {
      modelValue: false,
      mode: 'money',
      debts: [laptop, tickets],
      personName: 'Ахмед',
      direction: 'given',
      accounts,
      accountId: 'acc-1',
      ...props,
    },
    global: { stubs: { UOverlay: OverlayStub } },
  });
  await wrapper.setProps({ modelValue: true });
  await flushPromises();
  return wrapper;
}

const text = (testId: string) =>
  wrapper!.get(`[data-testid="${testId}"]`).text().replace(/\s+/g, ' ').trim();
const submit = () => wrapper!.get<HTMLButtonElement>('[data-testid="settle-submit"]');
const title = () => wrapper!.findComponent({ name: 'UOverlay' }).props('title');

async function press(...keys: string[]) {
  for (const k of keys) await wrapper!.get(`[data-testid="keypad-key-${k}"]`).trigger('click');
  await flushPromises();
}

beforeEach(() => setIsDesktopForTests(false));

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  setIsDesktopForTests(null);
  await flushPromises();
});

describe('SettleDebtsSheet', () => {
  describe('вопрос в заголовке', () => {
    it.each([
      [{}, 'Сколько вернул Ахмед?'],
      [{ personName: 'Мария' }, 'Сколько вернула Мария?'],
      [{ direction: 'taken' }, 'Сколько вы отдали Ахмеду?'],
      [{ mode: 'work' }, 'Сколько отработал Ахмед?'],
      [{ mode: 'work', direction: 'taken' }, 'Сколько вы отработали?'],
    ])('%o → %s', async (props, expected) => {
      await open(props);
      expect(title()).toBe(expected);
    });

    it('открывается диалогом на компьютере и по высоте содержимого', async () => {
      await open();
      const overlay = wrapper!.findComponent({ name: 'UOverlay' });
      expect(overlay.props('desktop')).toBe('dialog');
      expect(overlay.props('fill')).toBeFalsy();
    });
  });

  it('пустая сумма: серый ноль, подсказка про старший долг, кнопка неактивна', async () => {
    await open();
    expect(text('keypad-amount-display')).toBe('0');
    expect(text('settle-hint')).toBe('Пойдёт сначала в «На билеты»');
    expect(submit().element.disabled).toBe(true);
    expect(submit().text()).toBe('Записать');
  });

  it('набранная сумма: подсказка по распределению и «Записать N» с отправкой', async () => {
    await open();
    await press('1', '2', '0', '0', '000');
    expect(text('settle-hint')).toBe('Закроет «На билеты», останется 1 700 000');
    expect(submit().text().replace(/\s/g, ' ')).toBe('Записать 1 200 000');

    await submit().trigger('click');
    const [payload] = wrapper!.emitted('confirm')![0] as [Record<string, unknown>];
    expect(payload).toMatchObject({ payment_amount: 1_200_000, account_id: 'acc-1' });
    expect(payload).not.toHaveProperty('settle_with_work');
    expect(payload).not.toHaveProperty('excess_category_id');
    expect((payload.debts as { id: string }[]).map((d) => d.id).sort()).toEqual(['a', 'b']);
  });

  it('весь остаток — «Закрыть долги»', async () => {
    await open();
    await press('2', '9', '0', '0', '000');
    expect(text('settle-hint')).toBe('Закроет все долги');
    expect(submit().text()).toBe('Закрыть долги');
  });

  it('долгое ⌫ стирает всё', async () => {
    await open();
    await press('5', '000');
    await wrapper!.get('[data-testid="keypad-key-backspace"]').trigger('pointerdown');
    await new Promise((r) => setTimeout(r, 700));
    await wrapper!.get('[data-testid="keypad-key-backspace"]').trigger('pointerup');
    await flushPromises();
    expect(text('keypad-amount-display')).toBe('0');
  });

  describe('счёт', () => {
    it('«на счёт» у «вам должны», «со счёта» у «вы должны»', async () => {
      await open();
      expect(text('settle-account')).toBe('на счёт Основной ›');
      wrapper!.unmount();
      await open({ direction: 'taken' });
      expect(text('settle-account')).toBe('со счёта Основной ›');
    });

    it('тап раскрывает выбор, и платёж уходит на выбранный счёт', async () => {
      await open();
      await wrapper!.get('[data-testid="settle-account"]').trigger('click');
      const chip = wrapper!.findAll('button').find((b) => b.text().includes('Карта'));
      await chip!.trigger('click');
      expect(text('settle-account')).toBe('на счёт Карта ›');
      await press('1', '000');
      await submit().trigger('click');
      expect(wrapper!.emitted('confirm')![0][0]).toMatchObject({ account_id: 'acc-2' });
    });
  });

  it('отработка: вместо счёта поле «Чем отработал», в событии — заметка', async () => {
    await open({ mode: 'work' });
    expect(wrapper!.find('[data-testid="settle-account"]').exists()).toBe(false);
    await wrapper!.get('[data-testid="work-off-note"] input').setValue('Ремонт');
    await press('5', '0', '0', '000');
    expect(submit().text().replace(/\s/g, ' ')).toBe('Засчитать 500 000');
    await submit().trigger('click');
    expect(wrapper!.emitted('confirm')![0][0]).toMatchObject({
      payment_amount: 500_000,
      settle_with_work: true,
      work_note: 'Ремонт',
    });
  });

  it('разные валюты — чипы, и гасятся только долги выбранной', async () => {
    const usd = makeDebt({
      id: 'u',
      person_name: 'Ахмед',
      currency: 'USD',
      total_amount: 100,
      remaining_amount: 100,
      created_at: '2026-03-01T00:00:00.000Z',
    });
    await open({ debts: [tickets, usd] });
    const tabs = wrapper!.get('[data-testid="settle-currency"]');
    expect(tabs.text()).toContain('UZS');
    expect(tabs.text()).toContain('USD');

    await tabs
      .findAll('button')
      .find((b) => b.text() === 'USD')!
      .trigger('mousedown', { button: 0 });
    await flushPromises();
    await press('1', '0', '0');
    expect(text('settle-hint')).toBe('Это весь долг, он закроется');
    await submit().trigger('click');
    const payload = wrapper!.emitted('confirm')![0][0] as { debts: { id: string }[] };
    expect(payload.debts.map((d) => d.id)).toEqual(['u']);
  });

  it('долг в долларах: вместо «000» запятая, и центы уходят в сумме', async () => {
    const usd = makeDebt({
      id: 'u',
      person_name: 'Ахмед',
      currency: 'USD',
      total_amount: 100,
      remaining_amount: 100,
    });
    await open({ debts: [usd] });
    expect(wrapper!.find('[data-testid="keypad-key-000"]').exists()).toBe(false);

    await press('1', '2', 'decimal');
    expect(text('keypad-amount-display')).toBe('12,');
    await press('5', '0');
    expect(text('keypad-amount-display')).toBe('12,50');

    await submit().trigger('click');
    expect(wrapper!.emitted('confirm')![0][0]).toMatchObject({ payment_amount: 12.5 });
  });
});
