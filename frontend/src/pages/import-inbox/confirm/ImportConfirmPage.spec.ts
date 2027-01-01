import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import {
  clearLocalStorage,
  createTestQueryClient,
  createTestRouter,
  mockUser,
  renderWithProviders,
} from '@/test/test-utils';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { mockGivenDebtResponse } from '@/test/mocks/handlers/debts';
import { server } from '@/test/mocks/server';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import {
  importCard as card,
  IMPORT_OCCURRED_AT,
  inboxItem as importItem,
  serveImports,
  type Body,
} from '@/test/fixtures/importInbox';
import { importDraftStore } from '../model/importDraftStore';
import ImportConfirmPage from './ImportConfirmPage.vue';

const { toastSpy } = vi.hoisted(() => ({
  toastSpy: vi.fn(() => ({ id: 'toast', dismiss: vi.fn(), update: vi.fn() })),
}));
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

const OCCURRED_AT = IMPORT_OCCURRED_AT;

/** P2P-списание: на нём и предлагают записать покупку криптовалюты. */
const inboxItem = (id: string, overrides: Body = {}) =>
  importItem(id, { amount: -1_200_000, merchant: 'TEZ P2P CHIQIM', ...overrides });

function serve(options: Parameters<typeof serveImports>[0]) {
  const calls = serveImports(options);
  server.use(
    http.get('*/api/crypto/currencies', () =>
      HttpResponse.json([
        cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000),
        cryptoCurrencyResponse('CG:TETHER', 'USDT', 1),
      ]),
    ),
    uzsRatesHandler,
  );
  return calls;
}

const stub = { template: '<div />' };
let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(id = 'imp-1', queryClient = createTestQueryClient()) {
  const router = createTestRouter([
    { path: '/import-inbox', name: ROUTE_NAMES.IMPORT_INBOX, component: stub },
    { path: '/import-inbox/:id', name: ROUTE_NAMES.IMPORT_CONFIRM, component: stub },
  ]);
  router.push(`/import-inbox/${id}`);
  await router.isReady();
  wrapper = renderWithProviders(ImportConfirmPage, {
    router,
    queryClient,
    provideAuth: { user: mockUser },
  });
  await vi.waitFor(() => expect(wrapper!.find('[data-testid="type-button"]').exists()).toBe(true));
  return { page: wrapper, router };
}

const P2P_QUESTION = '[data-question="p2p"]';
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
  clearLocalStorage();
});

describe('ImportConfirmPage: остаток после записи', () => {
  const balanceLine = () => page().get('[role="status"]').text().replace(/\s+/g, ' ');
  const creditCard = {
    ...card,
    type: 'credit_card',
    creditLimit: 10_000_000,
    balances: [balanceResponse('acc-1', 'UZS', 0)],
  };

  it('на кредитной карте тратится лимит', async () => {
    serve({ inbox: [importItem('imp-1')], accounts: [creditCard] });
    await renderPage();
    await vi.waitFor(() => expect(balanceLine()).toContain('Останется 9 955 000'));
  });

  it('доход больше остатка — не нехватка', async () => {
    const poor = { ...card, balances: [balanceResponse('acc-1', 'UZS', 1000)] };
    serve({ inbox: [importItem('imp-1', { type: 'income', amount: 45_000 })], accounts: [poor] });
    await renderPage();
    await vi.waitFor(() => expect(balanceLine()).toContain('Станет 46 000'));
  });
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
    expect(page().find(P2P_QUESTION).exists()).toBe(false);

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

  it('ответ «Купил криптовалюту» на вопрос о P2P-списании открывает билет', async () => {
    serve({ inbox: [inboxItem('imp-1')] });
    await renderPage();

    const question = page().get(P2P_QUESTION);
    expect(question.text()).toContain('Куда ушли деньги?');
    await question
      .findAll('button')
      .find((button) => button.text() === 'Купил криптовалюту')!
      .trigger('click');
    await flushPromises();

    expect(has('ticket')).toBe(true);
    expect(page().find(P2P_QUESTION).exists()).toBe(false);
  });

  it('вопроса нет у обычного расхода, а у поступления нет и самой покупки', async () => {
    serve({
      inbox: [
        inboxItem('imp-1', { merchant: 'KORZINKA' }),
        inboxItem('imp-2', { type: 'income', amount: 500_000 }),
      ],
    });
    await renderPage('imp-1');
    expect(page().find(P2P_QUESTION).exists()).toBe(false);
    wrapper!.unmount();

    await renderPage('imp-2');
    expect(page().find(P2P_QUESTION).exists()).toBe(false);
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

  it('введённая сумма переходит в билет', async () => {
    serve({ inbox: [inboxItem('imp-1', { amount: null })] });
    await renderPage();
    await page().get('input[aria-label="Сумма"]').setValue('500000');
    await pickType('crypto');
    const sent = page().get<HTMLInputElement>('[data-testid="crypto-sent"] input').element;
    expect(sent.value.replace(/\s/g, '')).toBe('500000');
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

describe('ImportConfirmPage: очередь', () => {
  const three = () =>
    [1, 2, 3].map((n) =>
      importItem(`imp-${n}`, {
        merchant: `SHOP ${n}`,
        occurredAt: `2026-12-03T1${9 - n}:35:00.000Z`,
      }),
    );

  it('после записи второй из трёх открывается третья — уже «2 из 2»', async () => {
    serve({ inbox: three() });
    const { router } = await renderPage('imp-2');
    await vi.waitFor(() => expect(page().text()).toContain('Продукты'));
    expect(page().text()).toContain('2 из 3');
    await submit();
    await vi.waitFor(() => expect(page().text()).toContain('SHOP 3'));
    expect(router.currentRoute.value.params.id).toBe('imp-3');
    expect(page().text()).toContain('2 из 2');
  });

  it('операцию уже пишет инбокс: экран дожидается её и открывает следующую', async () => {
    serve({ inbox: three() });
    const queryClient = createTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
    await renderPage('imp-1', queryClient);
    wrapper!.unmount();
    const store = importDraftStore(queryClient);
    const recording = store.drafts.get('imp-1')!;
    recording.status = 'saving';

    const { router } = await renderPage('imp-1', queryClient);
    expect(router.currentRoute.value.params.id).toBe('imp-1');
    store.finish(recording);
    await vi.waitFor(() => expect(router.currentRoute.value.params.id).toBe('imp-2'));
  });
});

describe('ImportConfirmPage: снятие наличных', () => {
  it('неизвестный счёт наличных не подставляется наугад', async () => {
    const other = {
      ...mockAccountResponse,
      id: 'acc-2',
      name: 'Другая карта',
      balances: [balanceResponse('acc-2', 'UZS', 0)],
    };
    serve({
      accounts: [card, other],
      inbox: [importItem('imp-1', { amount: 60_600, isCashWithdrawal: true })],
    });
    await renderPage();
    await flushPromises();
    expect(page().get('[data-testid="cash-amounts"]').text()).toMatch(/60\s600.*60\s000/s);
    expect(page().text()).toContain('Выберите счёт');
    expect(page().get('[data-testid="submit-btn"]').attributes('disabled')).toBeDefined();
  });
});

describe('ImportConfirmPage: возврат долга и потерянный ответ', () => {
  async function renderIncome() {
    const calls = serve({
      inbox: [
        importItem('imp-1', { type: 'income', amount: 30_000, suggestedCategoryId: 'cat-salary' }),
      ],
      debts: [mockGivenDebtResponse],
    });
    const ledger = createDebtLedger();
    server.use(...ledger.handlers);
    await renderPage();
    return { calls, ledger };
  }

  async function clickButton(text: string) {
    // Шторки живут в body, сама страница — нет.
    const find = () =>
      [page().element as HTMLElement, document.body]
        .flatMap((root) => [...root.querySelectorAll('button')])
        .find((b) => !b.disabled && b.textContent?.includes(text));
    await vi.waitFor(() => expect(find(), text).toBeDefined());
    find()!.click();
    await flushPromises();
  }

  const alreadyRecorded = expect.objectContaining({ title: 'Уже записано', variant: 'warning' });

  async function recordThenRepay(when: 'before' | 'after') {
    const { calls, ledger } = await renderIncome();
    await clickButton('Нет, это доход');
    ledger.dropNext(when);
    await submit();
    await vi.waitFor(() => expect(ledger.bodies.operation).toHaveLength(1));
    await clickButton('Возврат долга');
    await clickButton('Алексей');
    await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
    return { calls, ledger };
  }

  it('доход уже записан: возврат не проводится, импорт закрыт доходом', async () => {
    const { calls, ledger } = await recordThenRepay('after');
    const [income] = [...ledger.expenses.values()];
    expect(ledger.settlements.size).toBe(0);
    expect(calls.confirms[0].body).toMatchObject({ transactionId: income.id });
    expect(toastSpy).toHaveBeenCalledWith(alreadyRecorded);
  });

  it('доход до сервера не дошёл: возврат проводится', async () => {
    const { ledger } = await recordThenRepay('before');
    expect(ledger.expenses.size).toBe(0);
    expect(ledger.settlements.size).toBe(1);
  });

  it('ответ на возврат потерян: повтор закрывает импорт тем же платежом', async () => {
    const { calls, ledger } = await renderIncome();
    ledger.dropNext('after');
    await clickButton('Да, вернул долг');
    await vi.waitFor(() => expect(ledger.bodies.settle).toHaveLength(1));
    await clickButton('Да, вернул долг');

    await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
    const [settlement] = [...ledger.settlements.values()];
    expect(ledger.settlements.size).toBe(1);
    expect(calls.confirms[0].body).toMatchObject({ transactionId: settlement.transaction!.id });
  });

  it('возврат записан, ответ потерян, выбрали «доход»: дохода поверх возврата нет', async () => {
    const { calls, ledger } = await renderIncome();
    ledger.dropNext('after');
    await clickButton('Да, вернул долг');
    await vi.waitFor(() => expect(ledger.bodies.settle).toHaveLength(1));
    await clickButton('Нет, это доход');
    await submit();

    await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
    expect(ledger.expenses.size).toBe(0);
    expect(toastSpy).toHaveBeenCalledWith(alreadyRecorded);
  });
});
