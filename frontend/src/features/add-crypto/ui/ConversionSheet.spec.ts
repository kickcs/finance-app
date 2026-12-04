import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser, bodyText } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { cryptoCurrencyResponse } from '@/test/fixtures/crypto';
import type { AccountWithBalances } from '@/entities/account';
import ConversionSheet from './ConversionSheet.vue';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

type Body = Record<string, unknown>;

const account = {
  id: 'acc-bn',
  name: 'Binance',
  balances: [
    { id: 'b1', account_id: 'acc-bn', currency: 'CG:TETHER', balance: 10_379.7, created_at: '' },
  ],
} as AccountWithBalances;

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  localStorage.clear();
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

async function inSheet<T extends Element = HTMLElement>(selector: string): Promise<T> {
  let found: T | null = null;
  await vi.waitFor(() => {
    found = document.body.querySelector<T>(selector);
    expect(found).not.toBeNull();
  });
  return found!;
}

function accountResponse(id: string, name: string, balances: Record<string, number>) {
  return {
    ...mockAccountResponse,
    id,
    name,
    balances: Object.entries(balances).map(([currency, balance]) => ({
      id: `${id}-${currency}`,
      accountId: id,
      currency,
      balance,
      createdAt: '',
    })),
  };
}

function serve(accounts: unknown[] = []) {
  const created: Body[] = [];
  server.use(
    http.get('*/api/accounts', () => HttpResponse.json(accounts)),
    http.get('*/api/crypto/currencies', () =>
      HttpResponse.json([
        cryptoCurrencyResponse('CG:TETHER', 'USDT', 1),
        cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000),
      ]),
    ),
    http.post('*/api/transactions', async ({ request }) => {
      created.push((await request.json()) as Body);
      return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-1', type: 'transfer' });
    }),
  );
  return created;
}

describe('ConversionSheet', () => {
  it('«Всё» отдаёт весь остаток, «Получил» — по рынку, «Обменять» пишет и закрывает', async () => {
    const created = serve();
    wrapper = renderWithProviders(ConversionSheet, {
      props: { modelValue: true, account },
      provideAuth: { user: mockUser },
      attachTo: document.body,
    });
    await vi.waitFor(() => expect(bodyText()).toContain('есть 10 379,7 USDT'));

    (await inSheet<HTMLButtonElement>('[data-testid="quick-share-1"]')).click();
    await vi.waitFor(() => expect(bodyText()).toContain('≈ $10,380 по сегодняшнему курсу'));
    const received = await inSheet('[data-testid="conversion-received"]');
    expect(received.textContent?.replace(/\u00a0/g, ' ')).toContain('0.103797');

    const submit = await inSheet<HTMLButtonElement>('[data-testid="conversion-submit"]');
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    submit.click();

    await vi.waitFor(() => expect(wrapper!.emitted('update:modelValue')?.at(-1)).toEqual([false]));
    expect(created).toEqual([
      expect.objectContaining({
        accountId: 'acc-bn',
        toAccountId: 'acc-bn',
        amount: 10_379.7,
        currency: 'CG:TETHER',
        toAmount: 0.103797,
        toCurrency: 'CG:BITCOIN',
      }),
    ]);
    // Пара запомнилась для следующего раза.
    expect(JSON.parse(localStorage.getItem('ouro:exchange-pairs') ?? '[]')).toEqual([
      { gave: 'CG:TETHER', got: 'CG:BITCOIN' },
    ]);
  });

  it('без счёта место выбирается там, где больше стартовой монеты, и меняется чипом', async () => {
    const created = serve([
      accountResponse('acc-tg', 'Кошелёк Telegram', { 'CG:TETHER': 20 }),
      accountResponse('acc-bn', 'Binance', { 'CG:TETHER': 300, 'CG:BITCOIN': 1 }),
    ]);
    localStorage.setItem(
      'ouro:exchange-pairs',
      JSON.stringify([{ gave: 'CG:TETHER', got: 'CG:BITCOIN' }]),
    );
    wrapper = renderWithProviders(ConversionSheet, {
      props: { modelValue: true, initialGave: 'CG:TETHER' },
      provideAuth: { user: mockUser },
      attachTo: document.body,
    });

    const places = await inSheet('[data-testid="conversion-places"]');
    await vi.waitFor(() =>
      expect(places.querySelector('[aria-checked="true"]')?.textContent).toContain('Binance'),
    );
    expect((await inSheet('[data-testid="conversion-pairs"]')).textContent).toContain('USDT');
    await vi.waitFor(() => expect(bodyText()).toContain('есть 300 USDT'));

    const telegram = [...places.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Telegram'),
    )!;
    telegram.click();
    await vi.waitFor(() => expect(bodyText()).toContain('есть 20 USDT'));

    (await inSheet<HTMLButtonElement>('[data-testid="quick-share-1"]')).click();
    const submit = await inSheet<HTMLButtonElement>('[data-testid="conversion-submit"]');
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    submit.click();
    await vi.waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toEqual(
      expect.objectContaining({
        accountId: 'acc-tg',
        toAccountId: 'acc-tg',
        toCurrency: 'CG:BITCOIN',
      }),
    );
  });
});
