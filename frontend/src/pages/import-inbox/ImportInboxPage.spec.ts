import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import type { QueryClient } from '@tanstack/vue-query';
import {
  bodyText,
  clearLocalStorage,
  createTestQueryClient,
  createTestRouter,
  mockUser,
  renderWithProviders,
} from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockCategoryResponses } from '@/test/mocks/handlers/categories';
import { mockGivenDebtResponse, mockTakenDebtResponse } from '@/test/mocks/handlers/debts';
import { mockDivergenceResponse, serveDivergences } from '@/test/mocks/handlers/divergences';
import { mockPersonResponse } from '@/test/mocks/handlers/people';
import { balanceResponse } from '@/test/fixtures/crypto';
import {
  IMPORT_OCCURRED_AT,
  importCard,
  inboxItem,
  serveImports,
  type Body,
} from '@/test/fixtures/importInbox';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import ImportInboxPage from './ImportInboxPage.vue';
import type { ImportDraft } from './model/importDraft';
import { importDraftStore } from './model/importDraftStore';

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

const cafeCategory = {
  ...mockCategoryResponses[0],
  id: 'cafe',
  name: 'Кафе',
  icon: 'restaurant',
};
const categories = [...mockCategoryResponses, cafeCategory];
const cafeItem = (id: string, amount: number, overrides: Body = {}) =>
  inboxItem(id, { merchant: 'EVOS', amount, suggestedCategoryId: 'cafe', ...overrides });

const stub = { template: '<div />' };
let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(
  expected: string | null = null,
  options: { queryClient?: QueryClient } = {},
) {
  const router = createTestRouter([
    { path: '/', name: ROUTE_NAMES.DASHBOARD, component: stub },
    { path: '/import-inbox', name: ROUTE_NAMES.IMPORT_INBOX, component: stub },
    { path: '/import-inbox/:id', name: ROUTE_NAMES.IMPORT_CONFIRM, component: stub },
    { path: '/scan-receipt', name: ROUTE_NAMES.SCAN_RECEIPT, component: stub },
  ]);
  router.push('/import-inbox');
  await router.isReady();
  wrapper = renderWithProviders(ImportInboxPage, {
    router,
    queryClient: options.queryClient,
    provideAuth: { user: mockUser },
    attachTo: document.body,
  });
  await vi.waitFor(() => {
    if (expected) expect(page().text()).toContain(expected);
    else expect(page().find('[data-testid^="group-"]').exists()).toBe(true);
  });
  return router;
}

const page = () => wrapper!;
const normalize = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ');
const group = (id: 'ready' | 'asking') => page().find(`[data-testid="group-${id}"]`);
const rows = (id: 'ready' | 'asking') =>
  group(id).exists()
    ? group(id)
        .findAll('li')
        .map((row) => normalize(row.text()))
    : [];
const recordAll = () => page().find('[data-testid="record-all"]');

function button(label: string | RegExp, root = page()) {
  const matches = (text: string) => (typeof label === 'string' ? text === label : label.test(text));
  const found = root
    .findAll('button')
    .find((b) => matches(normalize(b.text()).trim()) || matches(b.attributes('aria-label') ?? ''));
  if (!found) throw new Error(`Нет кнопки ${label}`);
  return found;
}

/** Кнопка в шторке: её содержимое уезжает в портал. */
async function clickInBody(label: string | RegExp) {
  const matches = (text: string) => (typeof label === 'string' ? text === label : label.test(text));
  const found = [...document.body.querySelectorAll('button')].filter((b) =>
    matches(normalize(b.textContent ?? '').trim()),
  );
  if (!found.length) throw new Error(`Нет кнопки ${label}`);
  found.at(-1)!.click();
  await flushPromises();
}

async function answer(label: string) {
  await button(label, group('asking') as unknown as ReturnType<typeof page>).trigger('click');
  await flushPromises();
}

const settled = (count: number) =>
  vi.waitFor(() => expect(rows('ready').length + rows('asking').length).toBe(count), 3000);

beforeEach(() => toastSpy.mockClear());

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
  clearLocalStorage();
});

describe('ImportInboxPage: группы', () => {
  it('делит операции на готовые и те, о которых надо спросить', async () => {
    serveImports({
      categories,
      inbox: [
        inboxItem('imp-1'),
        cafeItem('imp-2', -40_000),
        cafeItem('imp-3', -240_000),
        inboxItem('imp-4', { merchant: 'ZOOMRAD P2P UZ2HU>TO' }),
      ],
    });
    await renderPage();

    expect(rows('ready')).toHaveLength(2);
    expect(rows('ready')[0]).toContain('KORZINKA');
    expect(rows('ready')[0]).toContain('Продукты');
    expect(rows('asking')).toHaveLength(2);
    expect(rows('asking')[0]).toContain('Платили за других?');
    expect(rows('asking')[1]).toContain('Куда ушли деньги?');
    expect(recordAll().text()).toBe('Записать 2 готовые');
  });

  it('пока долги грузятся, групп нет: строки не прыгают между ними', async () => {
    serveImports({ inbox: [inboxItem('imp-1')] });
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get('*/api/debts', async () => {
        await gate;
        return HttpResponse.json([]);
      }),
    );
    const rendering = renderPage();
    await vi.waitFor(() => expect(wrapper?.text()).toContain('Хамкор'));
    expect(page().find('[data-testid^="group-"]').exists()).toBe(false);
    expect(recordAll().exists()).toBe(false);

    release();
    await rendering;
    expect(rows('ready')).toHaveLength(1);
  });

  it('список не загрузился: вместо пустого инбокса — ошибка и повтор', async () => {
    serveImports({ inbox: [inboxItem('imp-1')] });
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json({}, { status: 500 }), {
        once: true,
      }),
    );
    await renderPage('Не удалось загрузить операции');
    await button('Повторить').trigger('click');
    await vi.waitFor(() => expect(rows('ready')).toHaveLength(1));
  });

  it('одна готовая и ноль готовых', async () => {
    serveImports({ categories, inbox: [inboxItem('imp-1'), cafeItem('imp-2', -240_000)] });
    await renderPage();
    expect(recordAll().text()).toBe('Записать 1 готовую');

    await button(/^Записать: KORZINKA/).trigger('click');
    await settled(1);
    expect(group('ready').exists()).toBe(false);
    expect(recordAll().exists()).toBe(false);
  });

  it('операция в USD: вопроса про кафе нет, а без долларового счёта спрашивает счёт', async () => {
    const wallet = {
      ...mockAccountResponse,
      id: 'acc-usd',
      name: 'Visa',
      balances: [balanceResponse('acc-usd', 'USD', 300)],
    };
    const calls = serveImports({
      categories,
      accounts: [importCard, wallet],
      inbox: [
        cafeItem('imp-1', -200_000, { currency: 'USD', suggestedAccountId: 'acc-usd' }),
        inboxItem('imp-2', { currency: 'USD', amount: -12 }),
      ],
    });
    await renderPage();
    expect(rows('ready')).toHaveLength(1);
    expect(rows('asking')[0]).toContain('С какого счёта?');
    // Сумовый счёт не предлагаем: на нём операция сменила бы валюту.
    expect(rows('asking')[0]).not.toContain('Хамкор');

    await answer('Visa');
    expect(rows('ready')).toHaveLength(2);
    await button(/^Записать: KORZINKA/).trigger('click');
    await settled(1);
    expect(calls.transactions).toEqual([
      expect.objectContaining({ accountId: 'acc-usd', currency: 'USD', amount: 12 }),
    ]);
  });
});

describe('ImportInboxPage: расхождение с банком', () => {
  const notice = () => page().find('[data-testid="divergence"]');

  it('видно и тогда, когда подтверждать нечего', async () => {
    serveImports({ inbox: [] });
    server.use(serveDivergences([mockDivergenceResponse]));
    await renderPage('Нет импортов на подтверждение');
    await vi.waitFor(() => expect(notice().text()).toContain('Хамкор не сходится с банком'));
  });

  it('пока импорт записан, но не закрыт, ложного расхождения не показывает', async () => {
    const calls = serveImports({ inbox: [inboxItem('imp-1')] });
    let checks = 0;
    server.use(
      http.get('*/api/telegram-import/divergences', () => {
        checks++;
        // Операция уже в остатке, а импорт ещё ждёт подтверждения — посчитаны оба.
        const isCountedTwice = calls.transactions.length > calls.confirms.length;
        return HttpResponse.json({ items: isCountedTwice ? [mockDivergenceResponse] : [] });
      }),
    );
    const queryClient = createTestQueryClient();
    const seen: unknown[] = [];
    queryClient.getQueryCache().subscribe(({ query }) => {
      if (query.queryKey.includes('divergences')) seen.push(...((query.state.data as []) ?? []));
    });
    await renderPage(null, { queryClient });
    await recordAll().trigger('click');
    await settled(0);
    await vi.waitFor(() => expect(checks).toBeGreaterThan(1));
    await flushPromises();

    expect(calls.confirms).toHaveLength(1);
    expect(seen).toEqual([]);
  });
});

describe('ImportInboxPage: снятие наличных', () => {
  const wallet = {
    ...mockAccountResponse,
    id: 'acc-cash',
    name: 'Кошелёк',
    balances: [balanceResponse('acc-cash', 'UZS', 0)],
  };
  const withdrawal = inboxItem('imp-1', {
    amount: 60_600,
    merchant: 'HAMKORBANK ATB OLMAZ',
    suggestedCategoryId: null,
    isCashWithdrawal: true,
  });

  it('спрашивает счёт один раз и записывает перевод с комиссией', async () => {
    const calls = serveImports({ accounts: [importCard, wallet], inbox: [withdrawal] });
    await renderPage();
    expect(rows('asking')[0]).toContain('Куда положили наличные?');

    await answer('Кошелёк');
    expect(rows('ready')[0]).toContain('На «Кошелёк», комиссия 600');
    await button(/^Записать: Снятие наличных/).trigger('click');
    await settled(0);
    expect(calls.transactions).toEqual([
      expect.objectContaining({
        type: 'transfer',
        accountId: 'acc-1',
        toAccountId: 'acc-cash',
        amount: 60_000,
        toAmount: 60_000,
        feeAmount: 600,
      }),
    ]);
    expect(calls.confirms[0].body).toMatchObject({ accountId: 'acc-1', toAccountId: 'acc-cash' });
  });

  it('счёт прошлого снятия известен — операция сразу готова', async () => {
    serveImports({
      accounts: [importCard, wallet],
      inbox: [{ ...withdrawal, suggestedToAccountId: 'acc-cash' }],
    });
    await renderPage();
    expect(rows('ready')).toHaveLength(1);
    expect(rows('asking')).toHaveLength(0);
  });
});

describe('ImportInboxPage: запись', () => {
  const five = () => [1, 2, 3, 4, 5].map((n) => inboxItem(`imp-${n}`, { merchant: `SHOP ${n}` }));

  it('сбой на третьей из пяти не останавливает остальные; «Повторить» записывает её', async () => {
    let broken = true;
    const calls = serveImports({
      inbox: five(),
      failTransaction: (body) => broken && body.description === 'SHOP 3',
    });
    await renderPage();
    expect(recordAll().text()).toBe('Записать 5 готовых');

    await recordAll().trigger('click');
    await settled(1);
    expect(calls.transactions.map((t) => t.description)).toEqual([
      'SHOP 1',
      'SHOP 2',
      'SHOP 4',
      'SHOP 5',
    ]);
    expect(rows('ready')[0]).toContain('SHOP 3');
    expect(rows('ready')[0]).toContain('Недостаточно средств');
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Записано 4 из 5', variant: 'warning' }),
    );

    broken = false;
    await button('Повторить').trigger('click');
    await vi.waitFor(() => expect(page().text()).toContain('Нет импортов'), 3000);
    expect(calls.confirms.map((c) => c.id)).toEqual(['imp-1', 'imp-2', 'imp-4', 'imp-5', 'imp-3']);
  });

  it('операция создана, а подтверждение упало: повтор не создаёт вторую', async () => {
    const calls = serveImports({ inbox: [inboxItem('imp-1')], failConfirm: 1 });
    await renderPage();

    await button(/^Записать: KORZINKA/).trigger('click');
    await vi.waitFor(() =>
      expect(rows('ready')[0]).toContain('Операция записана, но импорт не закрылся'),
    );
    await button('Повторить').trigger('click');
    await vi.waitFor(() => expect(page().text()).toContain('Нет импортов'), 3000);

    expect(calls.transactions).toHaveLength(1);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: expect.objectContaining({ transactionId: 'tx-1' }) },
      { id: 'imp-1', body: expect.objectContaining({ transactionId: 'tx-1' }) },
    ]);
  });

  it('операцию, открытую на полном экране, очередь не трогает', async () => {
    const calls = serveImports({ inbox: five().slice(0, 3) });
    const queryClient = createTestQueryClient();
    await renderPage(null, { queryClient });
    await recordAll().trigger('click');
    importDraftStore(queryClient).drafts.get('imp-2')!.enterFullScreen();

    await settled(1);
    expect(calls.transactions.map((t) => t.description)).toEqual(['SHOP 1', 'SHOP 3']);
    expect(rows('ready')[0]).toContain('SHOP 2');
  });

  it('двойное нажатие записывает операцию один раз', async () => {
    const calls = serveImports({ inbox: five() });
    await renderPage();

    const one = button(/^Записать: SHOP 1/);
    one.trigger('click');
    one.trigger('click');
    const all = recordAll();
    all.trigger('click');
    all.trigger('click');
    await vi.waitFor(() => expect(page().text()).toContain('Нет импортов'), 5000);
    expect(calls.transactions).toHaveLength(5);
    expect(calls.confirms).toHaveLength(5);
  });

  it('уход с экрана: очередь дописывается, журнал несостоявшегося закрытия остаётся', async () => {
    const calls = serveImports({ inbox: five().slice(0, 3), failConfirm: 1 });
    const queryClient = createTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
    await renderPage(null, { queryClient });
    await recordAll().trigger('click');
    page().unmount();
    await vi.waitFor(() => expect(calls.confirms).toHaveLength(3));

    await renderPage(null, { queryClient });
    await settled(1);
    expect(rows('ready')[0]).toContain('SHOP 1');
    await button('Повторить').trigger('click');
    await vi.waitFor(() => expect(calls.confirms).toHaveLength(4));
    expect(calls.transactions).toHaveLength(3);
    expect(calls.confirms[3]).toEqual({
      id: 'imp-1',
      body: expect.objectContaining({ transactionId: 'tx-1' }),
    });
  });

  it('галочка появляется только после ответа сервера', async () => {
    serveImports({ inbox: [inboxItem('imp-1')] });
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post('*/api/telegram-import/inbox/:id/confirm', async () => {
        await gate;
        return HttpResponse.json({ success: true, counterpartId: null });
      }),
    );
    await renderPage();
    await button(/^Записать: KORZINKA/).trigger('click');
    await flushPromises();
    expect(button(/^Записать: KORZINKA/).attributes('aria-busy')).toBe('true');
    release();
    await vi.waitFor(() => expect(button(/^Записано: KORZINKA/).exists()).toBe(true));
  });
});

describe('ImportInboxPage: вопросы', () => {
  const income = (id: string, amount: number) =>
    inboxItem(id, {
      type: 'income',
      amount,
      merchant: 'Приход по P2P',
      suggestedCategoryId: 'cat-salary',
    });

  it('совпадение с долгом: «Да» проводит возврат, разница подписана', async () => {
    const calls = serveImports({
      inbox: [income('imp-1', 30_500)],
      debts: [mockGivenDebtResponse],
    });
    const settledDebts: Body[] = [];
    server.events.on('request:start', async ({ request }) => {
      if (request.url.endsWith('/debts/close-all')) {
        settledDebts.push((await request.clone().json()) as Body);
      }
    });
    await renderPage();
    expect(rows('asking')[0]).toContain('Алексей должен вам 30 000. Это возврат?');
    expect(rows('asking')[0]).toContain('Переплата');

    await answer('Да, вернул долг');
    await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
    server.events.removeAllListeners();
    expect(settledDebts).toEqual([
      expect.objectContaining({ debtIds: ['debt-1'], paymentAmount: 30_500 }),
    ]);
    expect(calls.transactions).toEqual([]);
  });

  it('совпадение с долгом: «Нет» переносит операцию в готовые', async () => {
    serveImports({ inbox: [income('imp-1', 30_000)], debts: [mockGivenDebtResponse] });
    await renderPage();
    await answer('Нет, это доход');
    expect(rows('asking')).toEqual([]);
    expect(rows('ready')[0]).toContain('Зарплата');
  });

  it('мой долг: вопрос зеркальный', async () => {
    serveImports({
      inbox: [inboxItem('imp-1', { amount: -100_000 })],
      debts: [mockTakenDebtResponse],
    });
    await renderPage();
    expect(rows('asking')[0]).toContain('Мария ждёт от вас 100 000. Это возврат?');
    await answer('Нет, это расход');
    expect(rows('ready')).toHaveLength(1);
  });

  it('P2P: перевод себе открывает полный экран, «Расход» ведёт к следующему вопросу', async () => {
    serveImports({
      inbox: [inboxItem('imp-1', { merchant: 'ZOOMRAD P2P', suggestedCategoryId: null })],
    });
    const router = await renderPage();
    await answer('Расход');
    expect(rows('asking')[0]).toContain('Что это было?');
    await answer('Транспорт');
    expect(rows('ready')[0]).toContain('Транспорт');
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.IMPORT_INBOX);
  });

  it('P2P: «На свой счёт» открывает полный экран', async () => {
    serveImports({ inbox: [inboxItem('imp-1', { merchant: 'ZOOMRAD P2P' })] });
    const router = await renderPage();
    await answer('На свой счёт');
    expect(router.currentRoute.value.params.id).toBe('imp-1');
  });

  it('нет суммы: её вводят в строке', async () => {
    serveImports({ inbox: [inboxItem('imp-1', { amount: null })] });
    await renderPage();
    expect(rows('asking')[0]).toContain('Сколько?');
    await group('asking').get('input').setValue('70000');
    await group('asking').get('form').trigger('submit');
    expect(rows('ready')[0]).toContain('70 000');
  });

  it('сумма введена: счёт предлагаем только в её валюте', async () => {
    const usd = { ...mockAccountResponse, id: 'acc-usd', name: 'Visa' };
    serveImports({
      accounts: [importCard, { ...usd, balances: [balanceResponse('acc-usd', 'USD', 300)] }],
      inbox: [inboxItem('imp-1', { amount: null, suggestedAccountId: null })],
    });
    await renderPage();
    await group('asking').get('input').setValue('50000');
    await group('asking').get('form').trigger('submit');
    expect(rows('asking')[0]).toContain('С какого счёта?');
    expect(rows('asking')[0]).toContain('Хамкор');
    expect(rows('asking')[0]).not.toContain('Visa');
  });

  it('банк отменил всю сумму: это не «не прислал»', async () => {
    serveImports({ inbox: [inboxItem('imp-1', { amount: 0 })] });
    await renderPage();
    expect(rows('asking')[0]).toContain('Банк отменил всю сумму');
  });

  it('кафе: «По чеку» передаёт сумму и валюту сканеру', async () => {
    serveImports({ categories, inbox: [cafeItem('imp-1', -240_000)] });
    const router = await renderPage();
    await answer('По чеку');
    expect(router.currentRoute.value.query).toEqual({
      importedId: 'imp-1',
      expectedAmount: '240000',
      expectedCurrency: 'UZS',
    });
  });

  describe('кафе: «Разделить»', () => {
    async function splitWithAlexey() {
      const calls = serveImports({ categories, inbox: [cafeItem('imp-1', -240_000)] });
      const ledger = createDebtLedger();
      server.use(
        http.get('*/api/people', () => HttpResponse.json([mockPersonResponse])),
        ...ledger.handlers,
      );
      await renderPage();
      await answer('Разделить');
      await vi.waitFor(() => clickInBody(/Алексей$/), 3000);
      await clickInBody('Применить');
      return { calls, ledger };
    }

    it('после выбора людей операция готова и записывается вместе с долгами', async () => {
      const { calls, ledger } = await splitWithAlexey();
      expect(rows('ready')[0]).toContain('разделено на 2');

      await recordAll().trigger('click');
      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      const [body] = ledger.bodies.split;
      expect(body).toMatchObject({
        transaction: { amount: 240_000, date: IMPORT_OCCURRED_AT },
        participants: [{ personName: 'Алексей', amount: 120_000 }],
      });
      expect(calls.confirms[0].body).toMatchObject({ transactionId: body.transaction.id });
    });

    it('ответ потерян: повтор закрывает импорт тем же расходом', async () => {
      const { calls, ledger } = await splitWithAlexey();
      ledger.dropNext('after');
      await recordAll().trigger('click');
      await vi.waitFor(() => expect(rows('ready')[0]).toContain('Не удалось записать операцию'));
      expect(calls.confirms).toEqual([]);

      await button('Повторить').trigger('click');
      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1), 3000);
      expect(ledger.expenses.size).toBe(1);
      expect(ledger.debts.size).toBe(1);
    });

    it('отказ сервера виден в строке, импорт остаётся', async () => {
      const { calls, ledger } = await splitWithAlexey();
      ledger.refuseNext(400, 'Недостаточно средств');
      await recordAll().trigger('click');
      await vi.waitFor(() => expect(rows('ready')[0]).toContain('Недостаточно средств'));
      expect(calls.confirms).toEqual([]);
    });
  });

  describe('«В долг»', () => {
    async function lendToIvan() {
      const queryClient = createTestQueryClient();
      await renderPage(null, { queryClient });
      importDraftStore(queryClient)
        .drafts.get('imp-1')!
        .applyDebtAssign({ personName: 'Иван', fee: 5_000 });
      await flushPromises();
      await button(/^Записать: KORZINKA/).trigger('click');
    }

    it('долг и комиссия пишутся одним запросом с датой операции', async () => {
      const calls = serveImports({ inbox: [inboxItem('imp-1', { amount: -305_000 })] });
      const ledger = createDebtLedger();
      server.use(...ledger.handlers);
      await lendToIvan();
      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));

      const [debt] = [...ledger.debts.values()];
      expect(debt).toMatchObject({
        personName: 'Иван',
        totalAmount: 300_000,
        feeAmount: 5_000,
        createdAt: IMPORT_OCCURRED_AT,
      });
      expect(calls.confirms[0].body).toMatchObject({ transactionId: debt.transactionId });
      expect(calls.transactions).toHaveLength(0);
    });

    it('ответ потерян: повтор закрывает импорт тем же долгом', async () => {
      const calls = serveImports({ inbox: [inboxItem('imp-1')] });
      const ledger = createDebtLedger();
      server.use(...ledger.handlers);
      ledger.dropNext('after');
      await lendToIvan();
      await vi.waitFor(() => expect(rows('ready')[0]).toContain('Не удалось создать долг'));
      expect(calls.confirms).toHaveLength(0);

      await button('Повторить').trigger('click');
      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      expect(ledger.debts.size).toBe(1);
    });
  });

  describe('вид записи сменили после потерянного ответа', () => {
    async function loseFirst(
      item: Body,
      prepare: (draft: ImportDraft) => void = () => {},
    ): Promise<{
      calls: ReturnType<typeof serveImports>;
      ledger: ReturnType<typeof createDebtLedger>;
      draft: ImportDraft;
    }> {
      const calls = serveImports({ inbox: [item] });
      const ledger = createDebtLedger();
      server.use(...ledger.handlers);
      const queryClient = createTestQueryClient();
      await renderPage(null, { queryClient });
      const draft = importDraftStore(queryClient).drafts.get('imp-1')!;
      prepare(draft);
      await flushPromises();
      ledger.dropNext('after');
      await recordAll().trigger('click');
      await vi.waitFor(() => expect(draft.error).not.toBeNull());
      expect(calls.confirms).toEqual([]);
      return { calls, ledger, draft };
    }

    const warnings = () =>
      toastSpy.mock.calls.map(([t]) => t).filter((t) => t.variant === 'warning');

    it('расход → «Разделить»: участники дописаны к тому же расходу', async () => {
      const { calls, ledger, draft } = await loseFirst(inboxItem('imp-1'));
      draft.split.setEnabled(true);
      draft.split.addParticipant('Алексей');
      await flushPromises();
      await button('Повторить').trigger('click');

      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      const [expense] = [...ledger.expenses.values()];
      expect(ledger.expenses.size).toBe(1);
      expect([...ledger.debts.values()]).toMatchObject([
        { personName: 'Алексей', totalAmount: 22_500, sourceTransactionId: expense.id },
      ]);
      expect(calls.confirms[0].body).toMatchObject({ transactionId: expense.id });
      expect(warnings()).toEqual([]);
    });

    it('«В долг» → обычный доход: импорт закрыт записанным долгом, о нём сказано', async () => {
      const { calls, ledger, draft } = await loseFirst(
        inboxItem('imp-1', { type: 'income', amount: 500_000, suggestedCategoryId: 'cat-salary' }),
        (d) => d.applyDebtAssign({ personName: 'Иван', fee: 0 }),
      );
      draft.resetDebtAssign();
      await flushPromises();
      await button('Повторить').trigger('click');

      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      expect(ledger.expenses.size).toBe(1);
      const [debt] = [...ledger.debts.values()];
      expect(calls.confirms[0].body).toMatchObject({ transactionId: debt.transactionId });
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0].title).toBe('Уже записано');
      expect(warnings()[0].description.replace(/\s/g, ' ')).toContain('500 000');
      expect(warnings()[0].description).toContain('Иван');
    });

    it('импорт не подтвердился, страницу перезагрузили: расход второй раз не пишется', async () => {
      const calls = serveImports({ inbox: [inboxItem('imp-1')], failConfirm: 1 });
      const ledger = createDebtLedger();
      server.use(...ledger.handlers);
      await renderPage();
      await recordAll().trigger('click');
      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      await flushPromises();
      page().unmount();
      await renderPage();
      await recordAll().trigger('click');

      await vi.waitFor(() => expect(calls.confirms).toHaveLength(2));
      expect(ledger.expenses.size).toBe(1);
      expect(calls.confirms[1].body).toEqual(calls.confirms[0].body);
    });

    it('страницу перезагрузили: повтор узнаёт записанный расход', async () => {
      const { calls, ledger } = await loseFirst(inboxItem('imp-1'));
      page().unmount();
      await renderPage();
      await recordAll().trigger('click');

      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      expect(ledger.expenses.size).toBe(1);
    });

    it('расход → «В долг»: второго списания нет', async () => {
      const { calls, ledger, draft } = await loseFirst(inboxItem('imp-1'));
      draft.applyDebtAssign({ personName: 'Иван', fee: 0 });
      await flushPromises();
      await button('Повторить').trigger('click');

      await vi.waitFor(() => expect(calls.confirms).toHaveLength(1));
      expect(ledger.expenses.size).toBe(1);
      expect(ledger.debts.size).toBe(0);
      expect(warnings()).toMatchObject([{ title: 'Уже записано' }]);
    });
  });

  it('профиль не загрузился: порог не меняем, иначе стёрли бы настройки главной', async () => {
    serveImports({ inbox: [inboxItem('imp-1')] });
    server.use(
      http.post('*/api/profiles/get-or-create', () => HttpResponse.json({}, { status: 500 })),
    );
    await renderPage();
    expect(button('Когда спрашивать про кафе').attributes('disabled')).toBeDefined();
  });

  it('порог сохраняется в профиле и сразу перераспределяет группы', async () => {
    const calls = serveImports({
      categories,
      inbox: [cafeItem('imp-1', -60_000), cafeItem('imp-2', -240_000)],
    });
    await renderPage();
    expect(rows('asking')).toHaveLength(1);

    await answer('Спрашивать от 100 000 сум');
    expect(bodyText()).toContain('Когда спрашивать про кафе');
    await clickInBody('От 50 000 сум');
    expect(rows('asking')).toHaveLength(2);

    await button('Когда спрашивать про кафе').trigger('click');
    await flushPromises();
    await clickInBody('Не спрашивать');
    expect(rows('asking')).toEqual([]);
    expect(rows('ready')).toHaveLength(2);
    await vi.waitFor(() =>
      expect(
        calls.profile.map((body) => (body.dashboardSettings as Body).cafeSplitThreshold),
      ).toEqual([50_000, null]),
    );
  });
});

describe('ImportInboxPage: раскрытая строка', () => {
  it('поля меняются на месте и уходят в запись', async () => {
    const calls = serveImports({ inbox: [inboxItem('imp-1')] });
    await renderPage();
    const toggle = page().get('li button[aria-expanded]');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    expect(rows('ready')[0]).toMatch(/Счёт.*Хамкор.*Категория.*Продукты.*Дата.*Комментарий/);

    await button(/^Категория/).trigger('click');
    await flushPromises();
    await clickInBody('Транспорт');
    expect(rows('ready')[0]).toContain('Транспорт');

    await button(/^Записать: KORZINKA/).trigger('click');
    await vi.waitFor(() => expect(calls.transactions).toHaveLength(1));
    expect(calls.transactions[0]).toMatchObject({ categoryId: 'cat-transport', amount: 45_000 });
  });

  it('«Отклонить» спрашивает подтверждение и ничего не записывает', async () => {
    const calls = serveImports({ inbox: [inboxItem('imp-1'), inboxItem('imp-2')] });
    await renderPage();
    await page().get('li button[aria-expanded]').trigger('click');
    await button('Отклонить').trigger('click');
    await flushPromises();
    expect(bodyText()).toContain('Отклонить импорт?');
    expect(calls.dismissed).toEqual([]);

    await clickInBody('Отклонить');
    await settled(1);
    expect(calls.dismissed).toEqual(['imp-1']);
    expect(calls.transactions).toEqual([]);
  });
});
