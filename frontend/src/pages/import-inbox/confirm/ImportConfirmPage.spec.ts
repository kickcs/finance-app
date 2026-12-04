import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import ImportConfirmPage from './ImportConfirmPage.vue';

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }));
vi.mock('@/shared/lib/composables/useToast', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock('@/app/router', () => ({
  navigateBackTo: vi.fn(),
  goBackOr: vi.fn(),
  transitionName: { value: 'fade' },
  resetOnboardingVerified: vi.fn(),
}));

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

type Body = Record<string, unknown>;

const card = {
  ...mockAccountResponse,
  id: 'acc-1',
  name: 'Хамкор',
  balances: [balanceResponse('acc-1', 'UZS', 5_000_000)],
};

const OCCURRED_AT = '2026-12-03T18:35:00.000Z';

function inboxItem(id: string, overrides: Body = {}) {
  return {
    id,
    type: 'expense',
    amount: -1_200_000,
    currency: 'UZS',
    merchant: 'TEZ P2P CHIQIM',
    cardMask: '*1951',
    occurredAt: OCCURRED_AT,
    balanceAfter: null,
    status: 'pending',
    transactionId: null,
    suggestedAccountId: 'acc-1',
    suggestedCategoryId: 'cat-groceries',
    createdAt: OCCURRED_AT,
    ...overrides,
  };
}

/** Сервер с журналом записей; `failConfirm` — сколько первых подтверждений упадёт. */
function serve(options: { inbox: Body[]; accounts?: Body[]; failConfirm?: number }) {
  const calls = {
    accounts: [] as Body[],
    transactions: [] as Body[],
    confirms: [] as { id: string; body: Body }[],
  };
  let failConfirm = options.failConfirm ?? 0;
  server.use(
    http.get('*/api/accounts', () => HttpResponse.json(options.accounts ?? [card])),
    http.get('*/api/telegram-import/inbox', () =>
      HttpResponse.json({ items: options.inbox, count: options.inbox.length }),
    ),
    http.get('*/api/crypto/currencies', () =>
      HttpResponse.json([
        cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000),
        cryptoCurrencyResponse('CG:TETHER', 'USDT', 1),
      ]),
    ),
    uzsRatesHandler,
    http.post('*/api/accounts', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.accounts.push(body);
      return HttpResponse.json({ ...mockAccountResponse, id: 'acc-place', name: body.name });
    }),
    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.transactions.push(body);
      return HttpResponse.json({
        ...mockTransactionResponse,
        id: `tx-${calls.transactions.length}`,
        type: body.type,
      });
    }),
    http.post('*/api/telegram-import/inbox/:id/confirm', async ({ params, request }) => {
      calls.confirms.push({ id: params.id as string, body: (await request.json()) as Body });
      if (failConfirm-- > 0) return HttpResponse.json({ message: 'boom' }, { status: 500 });
      return HttpResponse.json({ success: true, counterpartId: null });
    }),
  );
  return calls;
}

const stub = { template: '<div />' };
let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(id = 'imp-1') {
  const router = createTestRouter([
    { path: '/import-inbox', name: ROUTE_NAMES.IMPORT_INBOX, component: stub },
    { path: '/import-inbox/:id', name: ROUTE_NAMES.IMPORT_CONFIRM, component: stub },
  ]);
  router.push(`/import-inbox/${id}`);
  await router.isReady();
  wrapper = renderWithProviders(ImportConfirmPage, { router, provideAuth: { user: mockUser } });
  await vi.waitFor(() => expect(wrapper!.find('[data-testid="type-button"]').exists()).toBe(true));
  return { page: wrapper, router };
}

const page = () => wrapper!;
const has = (testId: string) => page().find(`[data-testid="${testId}"]`).exists();

async function pickType(type: 'expense' | 'income' | 'transfer' | 'crypto') {
  await page().get('[data-testid="type-button"]').trigger('click');
  await flushPromises();
  const option = document.body.querySelector<HTMLElement>(`[data-testid="type-option-${type}"]`);
  if (!option) throw new Error(`Нет варианта ${type}`);
  option.click();
  await flushPromises();
}

function typeInto(selector: string, value: string) {
  const input = page().get(`${selector} input`).element as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

async function pickInSheet(trigger: string, option: string) {
  await page().get(`[data-testid="${trigger}"]`).trigger('click');
  await flushPromises();
  const el = document.body.querySelector<HTMLElement>(`[data-testid="${option}"]`);
  if (!el) throw new Error(`Нет варианта ${option}`);
  el.click();
  await flushPromises();
}

async function submit() {
  await page().get('[data-testid="submit-btn"]').trigger('click');
  await flushPromises();
}

beforeEach(() => toastSpy.mockClear());

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

describe('ImportConfirmPage: покупка криптовалюты', () => {
  it('переключение в «Покупку криптовалюты» и обратно не портит обычную форму', async () => {
    const calls = serve({ inbox: [inboxItem('imp-1'), inboxItem('imp-2')] });
    const { router } = await renderPage();
    await vi.waitFor(() => expect(page().text()).toContain('Продукты'));

    await pickType('crypto');
    expect(page().get('[data-testid="type-button"]').text()).toContain('Покупка криптовалюты');
    expect(has('ticket')).toBe(true);
    expect(page().get('[data-testid="crypto-sent"]').text().replace(/\s/g, '')).toContain(
      '1200000',
    );
    // Сумма из уведомления не правится, категории и даты у покупки нет.
    expect(page().find('[data-testid="crypto-sent"] input').exists()).toBe(false);
    expect(page().text()).not.toContain('Категория');
    expect(has('crypto-hint')).toBe(false);

    await pickType('expense');
    expect(has('ticket')).toBe(false);
    expect(page().get('[data-testid="type-button"]').text()).toContain('Расход');
    expect(page().text()).toContain('Продукты');

    // Обычная ветка записывает расход как раньше: с категорией и суммой из уведомления.
    await submit();
    await vi.waitFor(() => expect(router.currentRoute.value.params.id).toBe('imp-2'));
    expect(calls.accounts).toEqual([]);
    expect(calls.transactions).toEqual([
      expect.objectContaining({
        type: 'expense',
        categoryId: 'cat-groceries',
        amount: 1_200_000,
        accountId: 'acc-1',
      }),
    ]);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: expect.objectContaining({ accountId: 'acc-1' }) },
    ]);
  });

  it('подсказка «Купил криптовалюту» у P2P-расхода открывает билет', async () => {
    serve({ inbox: [inboxItem('imp-1')] });
    await renderPage();

    expect(page().get('[data-testid="crypto-hint"]').text()).toContain('Это P2P-перевод');
    await page().get('[data-testid="crypto-hint"] button').trigger('click');
    await flushPromises();

    expect(has('ticket')).toBe(true);
    expect(has('crypto-hint')).toBe(false);
  });

  it('подсказки нет у обычного расхода, а у поступления нет и самой покупки', async () => {
    serve({
      inbox: [
        inboxItem('imp-1', { merchant: 'KORZINKA' }),
        inboxItem('imp-2', { type: 'income', amount: 500_000 }),
      ],
    });
    await renderPage('imp-1');
    expect(has('crypto-hint')).toBe(false);
    wrapper!.unmount();

    await renderPage('imp-2');
    expect(has('crypto-hint')).toBe(false);
    await page().get('[data-testid="type-button"]').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[data-testid="type-option-income"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="type-option-crypto"]')).toBeNull();
  });

  it('подтверждение записывает перевод на новый счёт места, закрывает импорт и ведёт к следующему', async () => {
    const calls = serve({ inbox: [inboxItem('imp-1'), inboxItem('imp-2')] });
    const { router } = await renderPage();
    await pickType('crypto');

    // По умолчанию: Binance (счёта ещё нет) и USDT из справочника.
    await vi.waitFor(() => expect(page().get('[data-testid="coin-chip"]').text()).toBe('USDT'));
    expect(page().get('[data-testid="place-chip"]').text()).toContain('Binance');
    expect(page().get('[data-testid="crypto-place-note"]').text()).toBe(
      'Счёт «Binance» появится сам, в портфеле его будет видно сразу.',
    );
    expect(page().get('[data-testid="rate-seam"]').attributes('data-state')).toBe('idle');
    expect(page().get('[data-testid="submit-btn"]').attributes('disabled')).toBeDefined();

    typeInto('[data-testid="add-crypto-received"]', '98.5');
    await flushPromises();
    expect(page().get('[data-testid="rate-seam"]').attributes('data-state')).toBe('rate');
    expect(page().get('[data-testid="add-crypto-estimate"]').text()).toContain('≈ $98.50');
    expect(page().get('[data-testid="submit-btn"]').attributes('disabled')).toBeUndefined();

    await submit();
    await vi.waitFor(() => expect(router.currentRoute.value.params.id).toBe('imp-2'));

    expect(calls.accounts).toEqual([
      expect.objectContaining({ name: 'Binance', color: '#F0B90B', type: 'basic' }),
    ]);
    expect(calls.transactions).toEqual([
      expect.objectContaining({
        type: 'transfer',
        categoryId: 'transfer',
        accountId: 'acc-1',
        amount: 1_200_000,
        currency: 'UZS',
        toAccountId: 'acc-place',
        toAmount: 98.5,
        toCurrency: 'CG:TETHER',
        date: OCCURRED_AT,
        description: 'TEZ P2P CHIQIM',
      }),
    ]);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: { transactionId: 'tx-1', accountId: 'acc-1' } },
    ]);
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Покупка записана', variant: 'success' }),
    );

    // Следующий импорт открывается обычной формой.
    await vi.waitFor(() => expect(has('ticket')).toBe(false));
    expect(page().get('[data-testid="type-button"]').text()).toContain('Расход');
  });

  it('сбой подтверждения: повтор только закрывает импорт, без второго перевода и счёта', async () => {
    const calls = serve({ inbox: [inboxItem('imp-1'), inboxItem('imp-2')], failConfirm: 1 });
    const { router } = await renderPage();
    await pickType('crypto');
    await vi.waitFor(() => expect(page().get('[data-testid="coin-chip"]').text()).toBe('USDT'));
    typeInto('[data-testid="add-crypto-received"]', '98.5');
    await flushPromises();

    await submit();
    await vi.waitFor(() =>
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning' })),
    );
    expect(router.currentRoute.value.params.id).toBe('imp-1');
    expect(has('ticket')).toBe(true);
    // Перевод уже записан — сменить тип значило бы записать вторую операцию.
    expect(page().get('[data-testid="type-button"]').attributes('disabled')).toBeDefined();
    // Правки билета повтор не заберёт — всё заморожено, остаётся только подтвердить.
    for (const chip of ['source-chip', 'place-chip', 'coin-chip']) {
      expect(page().get(`[data-testid="${chip}"]`).attributes('disabled')).toBeDefined();
    }
    expect(page().find('[data-testid="add-crypto-received"] input').exists()).toBe(false);
    const comment = page()
      .findAll('button')
      .find((b) => b.text().includes('Комментарий'));
    expect(comment?.attributes('disabled')).toBeDefined();

    await submit();
    await vi.waitFor(() => expect(router.currentRoute.value.params.id).toBe('imp-2'));
    expect(calls.accounts).toHaveLength(1);
    expect(calls.transactions).toHaveLength(1);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: { transactionId: 'tx-1', accountId: 'acc-1' } },
      { id: 'imp-1', body: { transactionId: 'tx-1', accountId: 'acc-1' } },
    ]);
  });

  it('место — свой счёт, монета — из шторки: перевод без нового счёта', async () => {
    const wallet = { ...mockAccountResponse, id: 'acc-2', name: 'Мой кошелёк', balances: [] };
    const calls = serve({ inbox: [inboxItem('imp-1')], accounts: [card, wallet] });
    const { router } = await renderPage();
    await pickType('crypto');

    await pickInSheet('place-chip', 'place-option-account-acc-2');
    expect(page().get('[data-testid="crypto-place-note"]').text()).toBe(
      'Криптовалюта ляжет на ваш счёт «Мой кошелёк».',
    );
    await pickInSheet('coin-chip', 'coin-sheet-suggestion-bitcoin');
    expect(page().get('[data-testid="coin-chip"]').text()).toBe('BTC');
    typeInto('[data-testid="add-crypto-received"]', '0.001');
    await flushPromises();

    await submit();
    // Импорт был последним — обратно в инбокс.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.IMPORT_INBOX));
    expect(calls.accounts).toEqual([]);
    expect(calls.transactions).toEqual([
      expect.objectContaining({
        accountId: 'acc-1',
        toAccountId: 'acc-2',
        toAmount: 0.001,
        toCurrency: 'CG:BITCOIN',
      }),
    ]);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: { transactionId: 'tx-1', accountId: 'acc-1' } },
    ]);
  });
  it('сумма из уведомления: источник — только балансы в его валюте', async () => {
    const multi = {
      ...card,
      balances: [balanceResponse('acc-1', 'UZS', 5_000_000), balanceResponse('acc-1', 'USD', 300)],
    };
    const usdCard = {
      ...mockAccountResponse,
      id: 'acc-3',
      name: 'Visa',
      balances: [balanceResponse('acc-3', 'USD', 100)],
    };
    const uzcard = {
      ...mockAccountResponse,
      id: 'acc-4',
      name: 'Uzcard',
      balances: [balanceResponse('acc-4', 'UZS', 900_000)],
    };
    const calls = serve({ inbox: [inboxItem('imp-1')], accounts: [multi, usdCard, uzcard] });
    const { router } = await renderPage();
    await pickType('crypto');

    await page().get('[data-testid="source-chip"]').trigger('click');
    await flushPromises();
    const options = [...document.body.querySelectorAll('[data-testid^="source-option-"]')].map(
      (el) => el.getAttribute('data-testid'),
    );
    expect(options).toEqual(['source-option-acc-1:UZS', 'source-option-acc-4:UZS']);

    // Счёт сменить можно, валюта остаётся валютой уведомления.
    document.body.querySelector<HTMLElement>('[data-testid="source-option-acc-4:UZS"]')!.click();
    await flushPromises();
    await vi.waitFor(() => expect(page().get('[data-testid="coin-chip"]').text()).toBe('USDT'));
    typeInto('[data-testid="add-crypto-received"]', '98.5');
    await flushPromises();
    await submit();
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.IMPORT_INBOX));
    expect(calls.transactions).toEqual([
      expect.objectContaining({ accountId: 'acc-4', amount: 1_200_000, currency: 'UZS' }),
    ]);
  });

  it('сумму вводят руками — источник выбирается из всех балансов', async () => {
    const multi = {
      ...card,
      balances: [balanceResponse('acc-1', 'UZS', 5_000_000), balanceResponse('acc-1', 'USD', 300)],
    };
    serve({ inbox: [inboxItem('imp-1', { amount: null })], accounts: [multi] });
    await renderPage();
    await pickType('crypto');

    await page().get('[data-testid="source-chip"]').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[data-testid="source-option-acc-1:USD"]')).not.toBeNull();
  });
});
