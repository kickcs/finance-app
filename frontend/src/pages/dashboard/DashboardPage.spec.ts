import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises, type DOMWrapper } from '@vue/test-utils';
import type { QueryClient } from '@tanstack/vue-query';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import DashboardPage from './DashboardPage.vue';
import {
  mockAccountResponse,
  mockSecondAccountResponse,
  mockCreditCardAccountResponse,
} from '@/test/mocks/handlers/accounts';
import {
  mockGivenDebtResponse,
  mockTakenDebtResponse,
  mockSecondGivenDebtResponse,
} from '@/test/mocks/handlers/debts';
import { mockBudgetResponse } from '@/test/mocks/handlers/budgets';
import {
  mockAnalyticsStatsResponse,
  mockAnalyticsWithDataResponse,
} from '@/test/mocks/handlers/analytics';
import { mockProfileResponse } from '@/test/mocks/handlers/profiles';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { mockQuickActionResponse } from '@/test/mocks/handlers/quick-actions';
import { portfolioFixture } from '@/test/fixtures/portfolio';
import { formatCurrency } from '@/shared/lib/format/currency';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { toLocalISODate } from '@/shared/lib/date';
import { armSharedElement } from '@/shared/lib/view-transition';
import { queryClient } from '@/shared/api/queryClient';
import { PullToRefresh } from '@/shared/ui';

// ---------------------------------------------------------------------------
// Mocks — vi.hoisted runs before vi.mock hoisting
// ---------------------------------------------------------------------------
const { navigateBackMock } = vi.hoisted(() => ({
  navigateBackMock: vi.fn(),
}));

// Морф в jsdom не играет — проверяем только, что кольцо его заводит.
vi.mock('@/shared/lib/view-transition', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  armSharedElement: vi.fn(),
}));

vi.mock('@/app/router', () => ({
  navigateBack: navigateBackMock,
  transitionName: { value: 'fade' },
  isSlideOrMorph: { value: false },
  resetOnboardingVerified: vi.fn(),
}));

vi.mock('@/features/install-pwa', () => ({
  InstallPwaBanner: {
    name: 'InstallPwaBanner',
    template: '<div data-testid="install-pwa-banner" />',
  },
  InstallPwaModal: { name: 'InstallPwaModal', template: '<div />' },
  usePwaInstall: () => ({
    showModal: { value: false },
    showBanner: { value: false },
    platform: 'desktop',
    isStandalone: false,
    isDismissed: { value: false },
    canUseNativePrompt: { value: false },
    openModal: vi.fn(),
    closeModal: vi.fn(),
    dismissBanner: vi.fn(),
    triggerNativeInstall: vi.fn(),
  }),
}));

vi.mock('@/shared/lib/composables/usePwaUpdate', () => ({
  usePwaUpdateToast: vi.fn(),
  usePwaUpdate: () => ({
    needRefresh: { value: false },
    updateServiceWorker: vi.fn(),
    checkForUpdate: vi.fn(),
  }),
}));

vi.mock('@/features/feature-hints', () => ({
  useFeatureHints: () => ({
    isDotDismissed: () => true,
    dismissDot: vi.fn(),
    incrementCounter: vi.fn(),
    shouldShowHint: () => false,
    dismissHint: vi.fn(),
    markHintShown: vi.fn(),
    getHintConfig: () => ({ title: 'hint', description: 'desc', actionLabel: 'Go' }),
  }),
  FeatureHintPopover: {
    name: 'FeatureHintPopover',
    template: '<div><slot /></div>',
    props: ['config', 'open', 'side'],
  },
}));

vi.mock('@/shared/lib/haptics', () => ({
  useHaptics: () => ({ trigger: vi.fn() }),
  trigger: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
const routes = [
  { path: '/', component: DashboardPage, name: 'dashboard' },
  { path: '/profile', component: { template: '<div />' }, name: 'profile' },
  { path: '/accounts', component: { template: '<div />' }, name: 'accounts' },
  { path: '/accounts/new', component: { template: '<div />' }, name: 'new-account' },
  { path: '/accounts/:id', component: { template: '<div />' }, name: 'account-detail' },
  { path: '/transactions/new', component: { template: '<div />' }, name: 'new-transaction' },
  { path: '/history', component: { template: '<div />' }, name: 'history' },
  { path: '/debts', component: { template: '<div />' }, name: 'debts-list' },
  { path: '/debts/new', component: { template: '<div />' }, name: 'new-debt' },
  { path: '/debts/person/:person', component: { template: '<div />' }, name: 'debt-person' },
  { path: '/debts/:id', component: { template: '<div />' }, name: 'debt-detail' },
  { path: '/analytics', component: { template: '<div />' }, name: 'analytics' },
  {
    path: '/settings/quick-actions',
    component: { template: '<div />' },
    name: 'settings-quick-actions',
  },
  { path: '/settings/dashboard', component: { template: '<div />' }, name: 'dashboard-settings' },
  { path: '/portfolio', component: { template: '<div />' }, name: 'portfolio' },
];

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------
let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(options?: {
  /** Не глушить ленивые компоненты — нужно, чтобы строка «Портфель» действительно загрузилась. */
  realAsync?: boolean;
  queryClient?: QueryClient;
}) {
  const router = createTestRouter(routes);
  router.push('/');
  await router.isReady();

  const wrapper = renderWithProviders(DashboardPage, {
    router,
    provideAuth: { user: mockUser },
    queryClient: options?.queryClient,
    global: {
      stubs: {
        // Stub heavy child components that have their own tests
        SetBudgetSheet: {
          name: 'SetBudgetSheet',
          template: '<div data-testid="set-budget-sheet" />',
        },
        QuickActionModal: { name: 'QuickActionModal', template: '<div />' },
        InstallPwaModal: { name: 'InstallPwaModal', template: '<div />' },
        // Ленивая строка «Портфель» в HomeBalance
        ...(options?.realAsync
          ? {}
          : { AsyncComponentWrapper: { name: 'AsyncComponentWrapper', template: '<div />' } }),
      },
    },
  });
  currentWrapper = wrapper;
  await flushPromises();
  await flushPromises();
  return { wrapper, router };
}

/** Текст без различия обычных и неразрывных пробелов, которые ставит Intl. */
function textOf(el: Pick<DOMWrapper<Element>, 'text'>): string {
  return el.text().replace(/\s+/g, ' ');
}

/** Цифры блока трат парами «подпись — сумма». */
function spendingFigures(spending: DOMWrapper<Element>): string[][] {
  return spending
    .findAll(':scope > span')
    .map((figure) => figure.findAll(':scope > span').map((part) => textOf(part)));
}

function heroLabel(wrapper: ReturnType<typeof renderWithProviders>): string {
  return (wrapper.find('[data-testid="home-balance"]').attributes('aria-label') ?? '').replace(
    /\s+/g,
    ' ',
  );
}

function useDashboardSettings(settings: {
  widgetOrder?: string[];
  hiddenWidgets?: string[];
  hiddenAccountIds?: string[];
}) {
  server.use(
    http.post('*/api/profiles/get-or-create', () =>
      HttpResponse.json({
        ...mockProfileResponse,
        dashboardSettings: {
          widgetOrder: [],
          hiddenWidgets: [],
          hiddenAccountIds: [],
          ...settings,
        },
      }),
    ),
  );
}

function useAccounts(accounts: unknown[]) {
  server.use(http.get('*/api/accounts', () => HttpResponse.json(accounts)));
}

function useDebts(debts: unknown[]) {
  server.use(http.get('*/api/debts', () => HttpResponse.json(debts)));
}

function useRecentTransactions(count: number) {
  const data = Array.from({ length: count }, (_, i) => ({
    ...mockTransactionResponse,
    id: `tx-${i + 1}`,
  }));
  server.use(
    http.get('*/api/transactions', () =>
      HttpResponse.json({ data, nextCursor: null, hasMore: false }),
    ),
  );
}

/** Аналитика за сегодня (startDate === endDate) и за финансовый месяц — разными ответами. */
function useSpending({ today, month }: { today: number; month: number }) {
  const todayRanges: string[] = [];
  server.use(
    http.get('*/api/transactions/stats/analytics', ({ request }) => {
      const params = new URL(request.url).searchParams;
      const isToday = params.get('startDate') === params.get('endDate');
      if (isToday) todayRanges.push(params.get('startDate') ?? '');
      const expense = isToday ? today : month;
      return HttpResponse.json({
        ...mockAnalyticsStatsResponse,
        totalExpense: expense,
        expenseByCurrency: expense > 0 ? { UZS: expense } : {},
      });
    }),
  );
  return todayRanges;
}

// ===========================================================================
describe('DashboardPage (телефон)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // DashboardPage — мобильная страница; jsdom и так «телефон», фиксируем явно.
    setIsDesktopForTests(false);
  });

  afterEach(async () => {
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    setIsDesktopForTests(null);
    await flushPromises();
  });

  // -----------------------------------------------------------------------
  // Шапка
  // -----------------------------------------------------------------------
  describe('шапка', () => {
    it('приветствует по имени из профиля', async () => {
      const { wrapper } = await renderPage();
      const greeting = textOf(wrapper.find('button[aria-label="Перейти в профиль"]'));
      // mockProfileResponse.name = 'Test User' — в приветствии только первое слово
      expect(greeting).toMatch(/^(Доброе утро|Добрый день|Добрый вечер|Доброй ночи), Test$/);
    });

    it('берёт первое слово из имени профиля', async () => {
      server.use(
        http.post('*/api/profiles/get-or-create', () =>
          HttpResponse.json({ ...mockProfileResponse, name: 'Александр Петров' }),
        ),
      );
      const { wrapper } = await renderPage();
      const greeting = textOf(wrapper.find('button[aria-label="Перейти в профиль"]'));
      expect(greeting).toContain('Александр');
      expect(greeting).not.toContain('Петров');
    });

    it('приветствие ведёт в профиль', async () => {
      const { wrapper, router } = await renderPage();
      await wrapper.find('button[aria-label="Перейти в профиль"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('profile');
    });

    it('кнопка настроек ведёт в настройки главной', async () => {
      const { wrapper, router } = await renderPage();
      await wrapper.find('button[aria-label="Настройки дашборда"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('dashboard-settings');
    });

    it('липкий баланс в шапке ведёт к счетам', async () => {
      const { wrapper, router } = await renderPage();
      await wrapper.find('button[aria-label="Перейти к счетам"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('accounts');
    });
  });

  // -----------------------------------------------------------------------
  // Баланс
  // -----------------------------------------------------------------------
  describe('баланс', () => {
    it('показывает общий баланс и ведёт к счетам', async () => {
      const { wrapper, router } = await renderPage();

      // Счёт по умолчанию — 50 000 сумов
      expect(heroLabel(wrapper)).toBe('Баланс 50 000 сўм, открыть счета');

      await wrapper.find('[data-testid="home-balance"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('accounts');
    });

    it('показывает баланс в валюте профиля', async () => {
      server.use(
        http.post('*/api/profiles/get-or-create', () =>
          HttpResponse.json({ ...mockProfileResponse, currency: 'USD' }),
        ),
      );
      const { wrapper } = await renderPage();
      expect(heroLabel(wrapper)).toMatch(/ \$, открыть счета$/);
    });

    it('пока счета грузятся, вместо баланса скелетон', async () => {
      let resolveAccounts!: () => void;
      server.use(
        http.get('*/api/accounts', async () => {
          await new Promise<void>((r) => {
            resolveAccounts = r;
          });
          return HttpResponse.json([mockAccountResponse]);
        }),
      );

      const { wrapper } = await renderPage();
      expect(wrapper.find('[data-testid="home-balance"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="home-accounts"]').exists()).toBe(false);

      resolveAccounts();
      await flushPromises();
      await flushPromises();

      expect(heroLabel(wrapper)).toBe('Баланс 50 000 сўм, открыть счета');
      expect(wrapper.find('[data-testid="home-accounts"]').exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Счета под балансом
  // -----------------------------------------------------------------------
  describe('строки счетов', () => {
    it('строка счёта ведёт на его страницу', async () => {
      useAccounts([mockAccountResponse, mockSecondAccountResponse]);
      const { wrapper, router } = await renderPage();

      const lines = wrapper.findAll('[data-testid="home-accounts"] li');
      expect(lines.map((li) => li.text())).toEqual([
        expect.stringContaining('Основной'),
        expect.stringContaining('Накопления'),
      ]);
      expect(textOf(lines[0])).toContain('50 000');

      await lines[0].find('button').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('account-detail');
      expect(router.currentRoute.value.params.id).toBe('acc-1');
    });

    it('кредитка с долгом показывает «долг по карте» красной суммой', async () => {
      useAccounts([mockAccountResponse, mockCreditCardAccountResponse]);
      const { wrapper } = await renderPage();

      const card = wrapper
        .findAll('[data-testid="home-accounts"] li')
        .find((li) => li.text().includes('Кредитная карта'));
      expect(card).toBeDefined();
      expect(textOf(card!)).toContain('долг по карте');
      expect(textOf(card!.find('.text-danger'))).toBe('-120 000');
    });

    it('скрытые из баланса счета сведены в ссылку «Ещё N счетов»', async () => {
      useAccounts([mockAccountResponse, mockSecondAccountResponse]);
      useDashboardSettings({ hiddenAccountIds: ['acc-2'] });
      const { wrapper, router } = await renderPage();

      const accounts = wrapper.find('[data-testid="home-accounts"]');
      expect(accounts.text()).toContain('Основной');
      expect(accounts.text()).not.toContain('Накопления');

      const more = wrapper.findAll('button').find((b) => b.text() === 'Ещё 1 счёт');
      expect(more).toBeDefined();
      await more!.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('accounts');
    });

    it('выключенные в настройках «Счета» убирают строки, но не баланс', async () => {
      useDashboardSettings({ hiddenWidgets: ['accounts'] });
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="home-balance"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="home-accounts"]').exists()).toBe(false);
      expect(wrapper.text()).not.toContain('Основной');
    });

    it('без счетов предлагает добавить первый', async () => {
      useAccounts([]);
      const { wrapper, router } = await renderPage();

      expect(wrapper.find('[data-testid="home-accounts"]').exists()).toBe(false);
      const add = wrapper.findAll('button').find((b) => b.text() === 'Добавить первый счёт');
      expect(add).toBeDefined();
      await add!.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('new-account');
    });
  });

  // -----------------------------------------------------------------------
  // Crypto in total balance
  // -----------------------------------------------------------------------
  describe('криптовалюта в общем балансе', () => {
    const rateTime = new Date();
    rateTime.setHours(14, 5, 0, 0);

    function cryptoCurrency(code: string, symbol: string, usdRate: number | null) {
      return {
        id: code.slice(3).toLowerCase(),
        code,
        symbol,
        name: symbol,
        iconUrl: `/crypto/icons/${code.slice(3).toLowerCase()}`,
        isStablecoin: false,
        usdRate,
        usdChange24h: null,
        rateUpdatedAt: usdRate === null ? null : rateTime.toISOString(),
      };
    }

    function balance(accountId: string, currency: string, amount: number) {
      return {
        id: `${accountId}-${currency}`,
        accountId,
        currency,
        balance: amount,
        createdAt: '',
      };
    }

    function useCryptoScenario(options: {
      cryptoBalances: Array<[string, number]>;
      currencies: ReturnType<typeof cryptoCurrency>[];
      hiddenAccount?: { currency: string; amount: number };
    }) {
      const exchange = {
        ...mockAccountResponse,
        balances: [
          balance('acc-1', 'UZS', 50_000),
          ...options.cryptoBalances.map(([code, amount]) => balance('acc-1', code, amount)),
        ],
      };
      const accounts = [exchange];
      if (options.hiddenAccount) {
        const { currency, amount } = options.hiddenAccount;
        accounts.push({
          ...mockSecondAccountResponse,
          balances: [balance('acc-2', currency, amount)],
        });
      }
      server.use(
        http.get('*/api/accounts', () => HttpResponse.json(accounts)),
        http.get('*/api/crypto/currencies', () => HttpResponse.json(options.currencies)),
        // 1 USD = 10 000 UZS
        http.get('*/api/exchange-rates/batch', () =>
          HttpResponse.json({
            baseCurrency: 'UZS',
            rates: { USD: { rate: 0.0001, updatedAt: '' } },
          }),
        ),
      );
      useDashboardSettings({ hiddenAccountIds: options.hiddenAccount ? ['acc-2'] : [] });
    }

    it('входит по живому курсу, рядом время курса', async () => {
      useCryptoScenario({
        cryptoBalances: [['CG:BITCOIN', 0.5]],
        currencies: [cryptoCurrency('CG:BITCOIN', 'BTC', 100_000)],
      });

      const { wrapper } = await renderPage();

      // 50 000 сумов + 0,5 BTC × 100 000 $ × 10 000
      expect(heroLabel(wrapper)).toBe('Баланс 500 050 000 сўм, открыть счета');
      expect(wrapper.find('[data-testid="balance-note"]').text()).toContain('По курсу на 14:05');
    });

    it('скрытый счёт с криптовалютой в итог не входит', async () => {
      useCryptoScenario({
        cryptoBalances: [],
        currencies: [cryptoCurrency('CG:ETHEREUM', 'ETH', 4_000)],
        hiddenAccount: { currency: 'CG:ETHEREUM', amount: 2 },
      });

      const { wrapper } = await renderPage();

      expect(heroLabel(wrapper)).toBe('Баланс 50 000 сўм, открыть счета');
    });

    it('валюта без курса исключена, итог помечен неполным', async () => {
      useCryptoScenario({
        cryptoBalances: [
          ['CG:BITCOIN', 0.5],
          ['CG:SOLANA', 10],
        ],
        currencies: [
          cryptoCurrency('CG:BITCOIN', 'BTC', 100_000),
          cryptoCurrency('CG:SOLANA', 'SOL', null),
        ],
      });

      const { wrapper } = await renderPage();

      expect(heroLabel(wrapper)).toBe('Баланс 500 050 000 сўм, открыть счета');
      const note = wrapper.find('[data-testid="balance-note"]').text();
      expect(note).toContain('Итог неполный');
      expect(note).toContain('SOL');
    });

    it('строка криптосчёта показывает стоимость по курсу', async () => {
      useCryptoScenario({
        cryptoBalances: [['CG:BITCOIN', 0.5]],
        currencies: [cryptoCurrency('CG:BITCOIN', 'BTC', 100_000)],
      });

      const { wrapper } = await renderPage();

      const row = textOf(wrapper.find('[data-testid="home-accounts"] li'));
      expect(row).toContain('Основной');
      expect(row).toContain('500 050 000');
      expect(row).not.toContain('CG:BITCOIN');
    });

    it('строка криптосчёта без курса показывает количество с тикером', async () => {
      useCryptoScenario({
        cryptoBalances: [['CG:SOLANA', 10]],
        currencies: [cryptoCurrency('CG:SOLANA', 'SOL', null)],
      });

      const { wrapper } = await renderPage();

      const row = textOf(wrapper.find('[data-testid="home-accounts"] li'));
      expect(row).toContain('SOL');
      expect(row).not.toContain('CG:SOLANA');
    });

    it('без криптовалюты подписи о курсе нет', async () => {
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="balance-note"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Строка «Портфель»
  // -----------------------------------------------------------------------
  describe('строка «Портфель»', () => {
    function useCryptoAccount(portfolio: Record<string, unknown> = portfolioFixture) {
      const portfolioRequests: string[] = [];
      useAccounts([
        {
          ...mockAccountResponse,
          balances: [
            { id: 'b-1', accountId: 'acc-1', currency: 'UZS', balance: 50_000, createdAt: '' },
            {
              id: 'b-2',
              accountId: 'acc-1',
              currency: 'CG:BITCOIN',
              balance: 0.0123,
              createdAt: '',
            },
          ],
        },
      ]);
      server.use(
        http.get('*/api/crypto/portfolio', ({ request }) => {
          portfolioRequests.push(request.url);
          return HttpResponse.json(portfolio);
        }),
      );
      return portfolioRequests;
    }

    it('у владельца криптовалюты показывает стоимость в основной валюте и ведёт в «Портфель»', async () => {
      useCryptoAccount();
      const { wrapper, router } = await renderPage({ realAsync: true });

      await vi.waitFor(() =>
        expect(wrapper.find('[data-testid="home-portfolio-line"]').exists()).toBe(true),
      );
      const line = wrapper.find('[data-testid="home-portfolio-line"]');
      const total = formatCurrency(31_488_000, 'UZS').replace(/\s+/g, ' ');
      await vi.waitFor(() => expect(textOf(line)).toContain(total));
      expect(line.text()).not.toContain('$');
      expect(line.text()).toContain('Портфель');

      await line.find('button').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('portfolio');
    });

    it('без курса USD к основной валюте показывает доллары', async () => {
      useCryptoAccount({ ...portfolioFixture, totalValue: null });
      const { wrapper } = await renderPage({ realAsync: true });

      await vi.waitFor(() =>
        expect(textOf(wrapper.find('[data-testid="home-portfolio-line"]'))).toContain('$2,460.00'),
      );
    });

    it('показывается, даже если раньше закрыли приглашение в портфель', async () => {
      // Крестик на приглашении прятал виджет «portfolio»; на телефоне его не вернуть в настройках.
      useCryptoAccount();
      useDashboardSettings({ hiddenWidgets: ['portfolio'] });
      const { wrapper } = await renderPage({ realAsync: true });

      await vi.waitFor(() =>
        expect(wrapper.find('[data-testid="home-portfolio-line"]').exists()).toBe(true),
      );
    });

    it('без криптовалюты строки нет и портфель не запрашивается', async () => {
      const portfolioRequests: string[] = [];
      server.use(
        http.get('*/api/crypto/portfolio', ({ request }) => {
          portfolioRequests.push(request.url);
          return HttpResponse.json(portfolioFixture);
        }),
      );
      const { wrapper } = await renderPage({ realAsync: true });
      await flushPromises();

      expect(wrapper.find('[data-testid="home-accounts"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="home-portfolio-line"]').exists()).toBe(false);
      expect(portfolioRequests).toEqual([]);
    });
  });

  it('потянуть-обновить запрашивает счета и операции по одному разу', async () => {
    const requests: string[] = [];
    const { wrapper } = await renderPage({ queryClient });
    const record = ({ request }: { request: Request }) => {
      requests.push(new URL(request.url).pathname);
    };
    server.events.on('request:start', record);
    await wrapper.findComponent(PullToRefresh).props('onRefresh')();
    server.events.removeListener('request:start', record);
    queryClient.clear();

    const countOf = (path: string) => requests.filter((url) => url === path).length;
    expect(countOf('/api/accounts')).toBe(1);
    expect(countOf('/api/transactions')).toBe(1);
    expect(countOf('/api/debts')).toBe(1);
  });

  // -----------------------------------------------------------------------
  // Быстрые траты
  // -----------------------------------------------------------------------
  describe('быстрые траты', () => {
    it('без настроенных действий предлагает их настроить', async () => {
      const { wrapper } = await renderPage();

      const section = wrapper.find('[data-testid="widget-quick-actions"]');
      expect(section.text()).toContain('Настроить быстрые действия');
    });

    it('настроенное действие — круг с подписью', async () => {
      server.use(
        http.get('*/api/quick-actions', () => HttpResponse.json([mockQuickActionResponse])),
      );
      const { wrapper } = await renderPage();

      const section = wrapper.find('[data-testid="widget-quick-actions"]');
      expect(section.find('button[aria-label="Добавить расход: Продукты"]').exists()).toBe(true);
      expect(section.text()).not.toContain('Настроить быстрые действия');
    });

    it('выключенные в настройках главной не показываются', async () => {
      useDashboardSettings({ hiddenWidgets: ['quick_actions'] });
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="widget-quick-actions"]').exists()).toBe(false);
    });

    it('скрытые в профиле (quickActionsHidden) не рисуют ряд', async () => {
      server.use(
        http.post('*/api/profiles/get-or-create', () =>
          HttpResponse.json({ ...mockProfileResponse, quickActionsHidden: true }),
        ),
      );
      const { wrapper } = await renderPage();

      expect(wrapper.find('[aria-label="Быстрые траты"]').exists()).toBe(false);
      expect(wrapper.text()).not.toContain('Настроить быстрые действия');
    });
  });

  // -----------------------------------------------------------------------
  // Долги
  // -----------------------------------------------------------------------
  describe('кольца долгов', () => {
    it('сначала «вам должны», потом «вы должны»; дуга — только у частично вернувших', async () => {
      // Сервер отдаёт «вы должны» первым — порядок задаёт главная
      useDebts([mockTakenDebtResponse, mockGivenDebtResponse]);
      const { wrapper } = await renderPage();

      const people = wrapper.findAll('[data-testid^="debt-person-"]');
      expect(people.map((p) => p.attributes('data-testid'))).toEqual([
        'debt-person-Алексей_given',
        'debt-person-Мария_taken',
      ]);
      // Алексей вернул 20 000 из 50 000, Мария — ничего
      expect(people[0].find('[data-testid="debt-ring-arc"]').exists()).toBe(true);
      expect(people[1].find('[data-testid="debt-ring-arc"]').exists()).toBe(false);
      expect(textOf(people[0])).toContain('30');
      expect(people[0].attributes('aria-label')).toContain('вам должны');
      expect(people[1].attributes('aria-label')).toContain('вы должны');
    });

    it('человек с одним долгом открывает этот долг', async () => {
      useDebts([mockGivenDebtResponse, mockTakenDebtResponse]);
      const { wrapper, router } = await renderPage();

      await wrapper.find('[data-testid="debt-person-Мария_taken"]').trigger('click');
      await flushPromises();

      expect(router.currentRoute.value.name).toBe('debt-detail');
      expect(router.currentRoute.value.params.id).toBe('debt-2');
    });

    it('человек с несколькими долгами открывает «Записку», и сумма кольца перетекает в неё', async () => {
      useDebts([mockGivenDebtResponse, mockSecondGivenDebtResponse]);
      const { wrapper, router } = await renderPage();
      vi.mocked(armSharedElement).mockClear();

      await wrapper.find('[data-testid="debt-person-Алексей_given"]').trigger('click');
      await flushPromises();

      expect(armSharedElement).toHaveBeenCalledWith('person-Алексей_given');
      expect(router.currentRoute.value.name).toBe('debt-person');
      expect(router.currentRoute.value.params.person).toBe('Алексей');
      expect(router.currentRoute.value.query.direction).toBe('given');
    });

    it('«Все» ведёт в список долгов', async () => {
      useDebts([mockGivenDebtResponse]);
      const { wrapper, router } = await renderPage();

      await wrapper.find('[data-testid="debt-rings-all"]').trigger('click');
      await flushPromises();

      expect(router.currentRoute.value.name).toBe('debts-list');
      expect(router.currentRoute.value.query).toEqual({});
    });

    it('без активных долгов ряда нет', async () => {
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="home-debt-rings"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="debt-rings-all"]').exists()).toBe(false);
    });

    it('выключенные в настройках главной не показываются', async () => {
      useDebts([mockGivenDebtResponse, mockTakenDebtResponse]);
      useDashboardSettings({ hiddenWidgets: ['debts'] });
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="widget-debts"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid^="debt-person-"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Траты и операции
  // -----------------------------------------------------------------------
  describe('траты и операции', () => {
    it('две цифры — траты за сегодня и за месяц — ведут в аналитику расходов', async () => {
      const todayRanges = useSpending({ today: 12_000, month: 250_000 });
      const { wrapper, router } = await renderPage();

      const spending = wrapper.find('[data-testid="home-spending"]');
      expect(spendingFigures(spending)).toEqual([
        ['Потрачено сегодня', '12 000'],
        ['За месяц', '250 000'],
      ]);
      // Сегодняшние траты спрашиваются у той же аналитики за один день — сегодняшний
      expect(todayRanges).toContain(toLocalISODate(new Date()));

      await spending.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('analytics');
      expect(router.currentRoute.value.query.type).toBe('expense');
    });

    it('без трат сегодня показывает ноль', async () => {
      useSpending({ today: 0, month: 250_000 });
      const { wrapper } = await renderPage();

      expect(spendingFigures(wrapper.find('[data-testid="home-spending"]'))).toEqual([
        ['Потрачено сегодня', '0'],
        ['За месяц', '250 000'],
      ]);
    });

    it('показывает не больше трёх последних операций и ведёт в историю', async () => {
      useRecentTransactions(5);
      const { wrapper, router } = await renderPage();

      const operations = wrapper.findAll('[data-testid="home-operations"] li');
      expect(operations).toHaveLength(3);
      expect(operations[0].text()).toContain('Продукты');

      const all = wrapper.find('[data-testid="home-history-link"]');
      expect(all.text()).toBe('Вся история');
      await all.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('history');
    });

    it('без операций предлагает добавить первую', async () => {
      const { wrapper, router } = await renderPage();

      expect(wrapper.find('[data-testid="home-operations"]').exists()).toBe(false);
      const add = wrapper.findAll('button').find((b) => b.text() === 'Добавить первую операцию');
      expect(add).toBeDefined();
      await add!.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.name).toBe('new-transaction');
    });

    it('выключенные в настройках главной «Последние транзакции» убирают блок', async () => {
      useRecentTransactions(2);
      useDashboardSettings({ hiddenWidgets: ['transactions'] });
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="widget-activity"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="home-spending"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Скрытие сумм
  // -----------------------------------------------------------------------
  describe('скрытие сумм', () => {
    function useFullHome() {
      useDebts([mockGivenDebtResponse]);
      useRecentTransactions(1);
      useSpending({ today: 12_000, month: 250_000 });
    }

    it('глаз в шапке прячет суммы везде и запоминает выбор', async () => {
      useFullHome();
      const { wrapper } = await renderPage();
      const toggle = wrapper.find('[data-testid="toggle-hidden"]');
      expect(toggle.attributes('aria-pressed')).toBe('false');

      await toggle.trigger('click');
      await flushPromises();

      expect(toggle.attributes('aria-pressed')).toBe('true');
      expect(localStorage.getItem('balance_hidden')).toBe('true');
      expect(wrapper.find('[data-testid="home-balance"]').text()).toContain('••••••');
      expect(heroLabel(wrapper)).not.toContain('50 000');
      for (const selector of [
        '[data-testid="home-accounts"]',
        '[data-testid="debt-person-Алексей_given"]',
        '[data-testid="home-spending"]',
        '[data-testid="home-operations"]',
      ]) {
        const text = textOf(wrapper.find(selector));
        expect(text, selector).toContain('••••');
        expect(text, selector).not.toMatch(/\d{2} \d{3}/);
      }

      await toggle.trigger('click');
      await flushPromises();

      expect(heroLabel(wrapper)).toBe('Баланс 50 000 сўм, открыть счета');
      expect(textOf(wrapper.find('[data-testid="home-spending"]'))).toContain('250 000');
    });

    it('читает скрытие из localStorage', async () => {
      localStorage.setItem('balance_hidden', 'true');
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="toggle-hidden"]').attributes('aria-pressed')).toBe('true');
      expect(wrapper.find('[data-testid="home-balance"]').text()).toContain('••••••');
      expect(wrapper.find('[data-testid="home-accounts"]').text()).toContain('••••');
    });
  });

  // -----------------------------------------------------------------------
  // Раскладка телефона
  // -----------------------------------------------------------------------
  describe('раскладка', () => {
    it('порядок блоков фиксированный и не зависит от widget_order', async () => {
      useDebts([mockGivenDebtResponse]);
      useDashboardSettings({
        widgetOrder: ['transactions', 'debts', 'budget', 'quick_actions', 'accounts'],
      });
      const { wrapper } = await renderPage();

      const layout = wrapper.find('[data-testid="dashboard-mobile-layout"]');
      const blocks = layout
        .findAll('[data-testid="home-balance"], [data-testid^="widget-"]')
        .map((el) => el.attributes('data-testid'));
      expect(blocks).toEqual([
        'home-balance',
        'widget-quick-actions',
        'widget-debts',
        'widget-activity',
      ]);
    });

    it('бюджета, топа расходов, подписок и приглашения в портфель на телефоне нет', async () => {
      server.use(
        http.get('*/api/budgets/current', () => HttpResponse.json(mockBudgetResponse)),
        http.get('*/api/transactions/stats/analytics', () =>
          HttpResponse.json(mockAnalyticsWithDataResponse),
        ),
      );
      const { wrapper } = await renderPage();

      const text = wrapper.text();
      expect(text).not.toMatch(/бюджет/i);
      expect(text).not.toContain('Расходы за месяц');
      expect(text).not.toContain('Подписки');
      expect(text).not.toContain('Криптопортфель');
      expect(wrapper.find('[data-testid="widget-budget"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="portfolio-invite"]').exists()).toBe(false);
    });
  });
});
