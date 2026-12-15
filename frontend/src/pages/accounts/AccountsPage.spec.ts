import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import AccountsPage from './AccountsPage.vue';
import {
  mockAccountResponse,
  mockSecondAccountResponse,
  mockCreditCardAccountResponse,
} from '@/test/mocks/handlers/accounts';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import { portfolioFixture } from '@/test/fixtures/portfolio';

// Stub for vuedraggable — renders scoped slot for each item
const DraggableStub = defineComponent({
  name: 'Draggable',
  props: { modelValue: { type: Array }, itemKey: { type: String } },
  emits: ['start', 'end', 'update:modelValue'],
  setup(props, { slots }) {
    return () =>
      h(
        'div',
        (props.modelValue ?? []).map((item: any) => slots.item?.({ element: item })),
      );
  },
});

// Mock app router
const { navigateBackMock } = vi.hoisted(() => ({
  navigateBackMock: vi.fn(),
}));
vi.mock('@/app/router', async () => {
  // Настоящий ref: useDeferredDraggable читает флаг через toValue.
  const { ref } = await import('vue');
  return {
    navigateBack: navigateBackMock,
    isPageTransitioning: ref(false),
    transitionName: { value: 'fade' },
    resetOnboardingVerified: vi.fn(),
  };
});

// ---------------------------------------------------------------------------

const routes = [
  { path: '/accounts', component: AccountsPage, name: 'accounts' },
  { path: '/', component: { template: '<div />' }, name: 'home' },
  { path: '/accounts/new', component: { template: '<div />' }, name: 'new-account' },
  { path: '/accounts/:id', component: { template: '<div />' }, name: 'account-detail' },
  { path: '/portfolio', component: { template: '<div />' }, name: 'portfolio' },
];

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(options?: { router?: ReturnType<typeof createTestRouter> }) {
  const router = options?.router ?? createTestRouter(routes);
  if (!options?.router) {
    router.push('/accounts');
    await router.isReady();
  }

  currentWrapper = renderWithProviders(AccountsPage, {
    router,
    provideAuth: { user: mockUser },
    global: {
      stubs: {
        // defineAsyncComponent(() => import('vuedraggable')) resolves to this stub
        AsyncComponentWrapper: DraggableStub,
      },
    },
  });
  await flushPromises();
  await flushPromises();
  return currentWrapper;
}

// ===========================================================================
describe('AccountsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  // -----------------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------------
  describe('rendering', () => {
    it('displays page title', async () => {
      const wrapper = await renderPage();
      expect(wrapper.text()).toContain('Счета');
    });

    it('shows total balance card', async () => {
      const wrapper = await renderPage();
      expect(wrapper.text()).toContain('Общий баланс');
    });

    it('shows accounts section header with count', async () => {
      const wrapper = await renderPage();
      expect(wrapper.text()).toContain('Мои счета');
    });

    it('renders account card with name', async () => {
      const wrapper = await renderPage();
      expect(wrapper.text()).toContain('Основной');
    });

    it('renders multiple account cards', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Основной');
      expect(wrapper.text()).toContain('Накопления');
    });

    it('рисует строки счетов с ручками перетаскивания', async () => {
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Основной');
      expect(wrapper.findAll('.drag-handle').length).toBeGreaterThan(0);
    });
  });

  // -----------------------------------------------------------------------
  // Долг по кредитным картам
  // -----------------------------------------------------------------------
  describe('credit card debt line', () => {
    it('shows the card debt under the total balance', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockCreditCardAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      const line = wrapper.find('[data-testid="credit-card-debt-line"]');
      expect(line.exists()).toBe(true);
      expect(line.text()).toContain('в т.ч. долг по картам');
      expect(line.text()).toContain('120\u00A0000');
    });

    it('hides the line when no card carries debt', async () => {
      server.use(http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])));
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="credit-card-debt-line"]').exists()).toBe(false);
    });

    it('subtracts card debt from the total balance', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockCreditCardAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      // 50 000 (basic) + (−120 000) (кредитка) = −70 000
      expect(wrapper.text()).toContain('70\u00A0000');
    });
  });

  // -----------------------------------------------------------------------
  // Empty State
  // -----------------------------------------------------------------------
  describe('empty state', () => {
    it('shows empty state when no accounts', async () => {
      server.use(http.get('*/api/accounts', () => HttpResponse.json([])));
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="accounts-empty-state"]').exists()).toBe(true);
      expect(wrapper.text()).toContain('У вас пока нет счетов');
    });

    it('empty state has create account action', async () => {
      server.use(http.get('*/api/accounts', () => HttpResponse.json([])));
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Создать счёт');
    });
  });

  // -----------------------------------------------------------------------
  // Total Balance
  // -----------------------------------------------------------------------
  describe('total balance', () => {
    it('shows formatted total balance for single account', async () => {
      const wrapper = await renderPage();
      // Account has 50000 UZS, user currency is UZS → "50\u00A0000"
      expect(wrapper.text()).toContain('50\u00A0000');
    });

    it('shows total balance for multi-currency accounts', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      // Both accounts are shown — total is sum of converted balances
      expect(wrapper.text()).toContain('Общий баланс');
    });
  });

  // -----------------------------------------------------------------------
  // Криптовалюта в общем балансе
  // -----------------------------------------------------------------------
  describe('криптовалюта в общем балансе', () => {
    function useCryptoAccount(
      cryptoBalances: Array<[string, number]>,
      currencies: ReturnType<typeof cryptoCurrencyResponse>[],
    ) {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([
            {
              ...mockAccountResponse,
              balances: [
                balanceResponse('acc-1', 'UZS', 50_000),
                ...cryptoBalances.map(([code, amount]) => balanceResponse('acc-1', code, amount)),
              ],
            },
          ]),
        ),
        http.get('*/api/crypto/currencies', () => HttpResponse.json(currencies)),
        uzsRatesHandler,
      );
    }

    it('входит по живому курсу к USD, а не как сумы', async () => {
      useCryptoAccount(
        [['CG:BITCOIN', 0.5]],
        [cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000)],
      );

      const wrapper = await renderPage();

      // 50 000 сумов + 0,5 BTC × 100 000 $ × 10 000
      expect(wrapper.text()).toContain('500\u00A0050\u00A0000');
    });

    it('валюта без курса исключена, итог помечен неполным', async () => {
      useCryptoAccount(
        [
          ['CG:BITCOIN', 0.5],
          ['CG:SOLANA', 10],
        ],
        [
          cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000),
          cryptoCurrencyResponse('CG:SOLANA', 'SOL', null),
        ],
      );

      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('500\u00A0050\u00A0000');
      const note = wrapper.find('[data-testid="balance-note"]').text();
      expect(note).toContain('Итог неполный');
      expect(note).toContain('SOL');
    });

    function useBinance(
      balances: Array<[string, number]>,
      currencies: ReturnType<typeof cryptoCurrencyResponse>[],
    ) {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([
            {
              ...mockAccountResponse,
              name: 'Binance',
              balances: balances.map(([code, amount]) => balanceResponse('acc-1', code, amount)),
            },
          ]),
        ),
        http.get('*/api/crypto/currencies', () => HttpResponse.json(currencies)),
        uzsRatesHandler,
      );
    }

    const accountRow = (wrapper: Awaited<ReturnType<typeof renderPage>>) =>
      wrapper.findComponent({ name: 'AccountCard' }).text();

    it('строка криптосчёта: стоимость по живому курсу и количество с тикером', async () => {
      useBinance(
        [
          ['USD', 0],
          ['CG:BITCOIN', 0.0155],
        ],
        [cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000)],
      );

      const row = accountRow(await renderPage());

      // 0,0155 BTC × 100 000 $ × 10 000 = 15,5 млн сумов
      expect(row).toContain('15,5\u00A0млн');
      expect(row).toContain('0,0155');
      expect(row).toContain('BTC');
      expect(row).not.toContain('CG:BITCOIN');
      expect(row).not.toContain('$0');
    });

    it('строка криптосчёта без курса: только количество, без ложной стоимости', async () => {
      useBinance(
        [
          ['USD', 0],
          ['CG:SOLANA', 10],
        ],
        [cryptoCurrencyResponse('CG:SOLANA', 'SOL', null)],
      );

      const row = accountRow(await renderPage());

      expect(row).toContain('SOL');
      expect(row).not.toContain('CG:SOLANA');
      expect(row).not.toContain('$0');
      expect(row).not.toContain('UZS');
    });
  });

  // -----------------------------------------------------------------------
  // Портфель под списком счетов
  // -----------------------------------------------------------------------
  describe('строка портфеля', () => {
    const cryptoAccountsHandler = http.get('*/api/accounts', () =>
      HttpResponse.json([
        {
          ...mockAccountResponse,
          balances: [
            balanceResponse('acc-1', 'UZS', 50_000),
            balanceResponse('acc-1', 'CG:BITCOIN', 0.0123),
          ],
        },
      ]),
    );

    const portfolioRow = (wrapper: Awaited<ReturnType<typeof renderPage>>) =>
      wrapper.find('[data-testid="accounts-portfolio-row"]');

    it('без крипты: пунктирная строка с пояснением, без суммы и без запроса портфеля', async () => {
      const portfolioRequested = vi.fn();
      server.use(
        http.get('*/api/crypto/portfolio', () => {
          portfolioRequested();
          return HttpResponse.json(portfolioFixture);
        }),
      );

      const row = portfolioRow(await renderPage());

      expect(row.exists()).toBe(true);
      expect(row.classes()).toContain('border-dashed');
      expect(row.text()).toContain('Портфель');
      expect(row.text()).toContain('Криптовалюта по текущему курсу');
      expect(row.find('[data-testid="accounts-portfolio-amount"]').exists()).toBe(false);
      expect(portfolioRequested).not.toHaveBeenCalled();
    });

    it('с криптой: итог в основной валюте и тикеры открытых позиций', async () => {
      server.use(
        cryptoAccountsHandler,
        http.get('*/api/crypto/portfolio', () => HttpResponse.json(portfolioFixture)),
      );

      const row = portfolioRow(await renderPage());

      expect(row.classes()).not.toContain('border-dashed');
      // SOL продан целиком и в перечень не входит: BTC, ETH, USDT + PEPE
      expect(row.find('[data-testid="accounts-portfolio-meta"]').text()).toBe(
        'BTC, ETH, USDT и ещё 1',
      );
      // 31 488 000 сумов из totalValue, а не 2460 $
      const amount = row.find('[data-testid="accounts-portfolio-amount"]').text();
      expect(amount).toContain('31,49\u00A0млн');
      expect(amount).not.toContain('$');
    });

    it('пока портфель грузится, держателю не мигает пустая строка', async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      server.use(
        cryptoAccountsHandler,
        http.get('*/api/crypto/portfolio', async () => {
          await gate;
          return HttpResponse.json(portfolioFixture);
        }),
      );

      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="accounts-portfolio-skeleton"]').exists()).toBe(true);
      expect(portfolioRow(wrapper).exists()).toBe(false);
      expect(wrapper.text()).not.toContain('Криптовалюта по текущему курсу');

      release();
      await flushPromises();
      await flushPromises();

      expect(wrapper.find('[data-testid="accounts-portfolio-skeleton"]').exists()).toBe(false);
      expect(portfolioRow(wrapper).classes()).not.toContain('border-dashed');
      expect(portfolioRow(wrapper).text()).toContain('BTC');
    });

    it('тап открывает портфель', async () => {
      const router = createTestRouter(routes);
      router.push('/accounts');
      await router.isReady();
      const pushSpy = vi.spyOn(router, 'push');

      const wrapper = await renderPage({ router });
      await portfolioRow(wrapper).trigger('click');

      expect(pushSpy).toHaveBeenCalledWith({ name: 'portfolio' });
    });
  });

  // -----------------------------------------------------------------------
  // Navigation
  // -----------------------------------------------------------------------
  describe('navigation', () => {
    it('add account button is present', async () => {
      const wrapper = await renderPage();
      const addBtn = wrapper.find('button[aria-label="Добавить счёт"]');
      expect(addBtn.exists()).toBe(true);
    });

    it('clicking add button navigates to new account page', async () => {
      const router = createTestRouter(routes);
      router.push('/accounts');
      await router.isReady();
      const pushSpy = vi.spyOn(router, 'push');

      const wrapper = await renderPage({ router });

      const addBtn = wrapper.find('button[aria-label="Добавить счёт"]');
      await addBtn.trigger('click');

      expect(pushSpy).toHaveBeenCalledWith({ name: 'new-account' });
    });

    it('clicking account card navigates to detail page', async () => {
      const router = createTestRouter(routes);
      router.push('/accounts');
      await router.isReady();
      const pushSpy = vi.spyOn(router, 'push');

      const wrapper = await renderPage({ router });

      const accountCard = wrapper.findComponent({ name: 'AccountCard' });
      expect(accountCard.exists()).toBe(true);
      await accountCard.trigger('click');

      expect(pushSpy).toHaveBeenCalledWith({
        name: 'account-detail',
        params: { id: 'acc-1' },
      });
    });
  });

  // -----------------------------------------------------------------------
  // Back navigation
  // -----------------------------------------------------------------------
  describe('back navigation', () => {
    it('back button calls navigateBack', async () => {
      const wrapper = await renderPage();
      const backBtn = wrapper.find('button[aria-label="Назад"]');
      expect(backBtn.exists()).toBe(true);
      await backBtn.trigger('click');
      expect(navigateBackMock).toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Credit card account display
  // -----------------------------------------------------------------------
  describe('account types', () => {
    it('renders credit card account in list', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockCreditCardAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Основной');
      expect(wrapper.text()).toContain('Кредитная карта');
    });
  });

  // -----------------------------------------------------------------------
  // Section header add button
  // -----------------------------------------------------------------------
  describe('section header', () => {
    it('section header add button navigates to new account page', async () => {
      const router = createTestRouter(routes);
      router.push('/accounts');
      await router.isReady();
      const pushSpy = vi.spyOn(router, 'push');

      const wrapper = await renderPage({ router });

      // SectionHeader renders an add button via show-add prop
      const sectionHeader = wrapper.findComponent({ name: 'SectionHeader' });
      expect(sectionHeader.exists()).toBe(true);

      // Emit add-click
      sectionHeader.vm.$emit('add-click');
      await flushPromises();

      expect(pushSpy).toHaveBeenCalledWith({ name: 'new-account' });
    });
  });

  // -----------------------------------------------------------------------
  // Edge cases
  // -----------------------------------------------------------------------
  describe('edge cases', () => {
    it('shows zero total balance when all accounts have zero balance', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([
            {
              ...mockAccountResponse,
              balance: 0,
              balances: [
                {
                  id: 'bal-z',
                  accountId: 'acc-1',
                  currency: 'UZS',
                  balance: 0,
                  createdAt: '2025-01-01T00:00:00.000Z',
                },
              ],
            },
          ]),
        ),
      );
      const wrapper = await renderPage();

      // Total balance should show "0 UZS" (formatted zero)
      expect(wrapper.text()).toContain('Общий баланс');
      expect(wrapper.text()).toContain('0\u00A0UZS');
    });
  });
});
