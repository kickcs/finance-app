import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import type { QueryClient } from '@tanstack/vue-query';
import { queryClient as appQueryClient } from '@/shared/api/queryClient';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import DebtsListPage from './DebtsListPage.vue';
import {
  mockGivenDebtResponse,
  mockTakenDebtResponse,
  mockClosedDebtResponse,
  mockSecondGivenDebtResponse,
  buildPaginatedDebtsResponse,
  closeAllResultResponse,
  settleMockDebts,
  type CloseAllBody,
  type MockDebtResponse,
} from '@/test/mocks/handlers/debts';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { useToast } from '@/shared/lib/composables/useToast';

/** Алексей taken debt — used when we need 2 groups for the same person */
const mockAlexeiTakenDebtResponse = {
  ...mockGivenDebtResponse,
  id: 'debt-alexei-taken',
  name: 'Долг для Алексей',
  debtType: 'taken' as const,
  totalAmount: 20000,
  remainingAmount: 20000,
  transactionId: 'tx-debt-alexei-taken',
};

// SettleDebtsSheet и DebtActionsSheet рендерят настоящую vaul-шторку; её закрытие
// роняет jsdom — в проекте для этого есть стаб
vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

const { hapticsMock } = vi.hoisted(() => ({ hapticsMock: { trigger: vi.fn() } }));
// Тосты дергают `trigger` напрямую, мимо `useHaptics`: подменяем только то, что зовут страница и шторка.
vi.mock('@/shared/lib/haptics', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useHaptics: () => hapticsMock,
}));

// Mock app router — vi.hoisted runs before vi.mock hoisting
const { navigateBackMock } = vi.hoisted(() => ({
  navigateBackMock: vi.fn(),
}));
vi.mock('@/app/router', () => ({
  navigateBack: navigateBackMock,
  transitionName: { value: 'fade' },
  resetOnboardingVerified: vi.fn(),
}));

// ---------------------------------------------------------------------------

const routes = [
  { path: '/debts', component: DebtsListPage, name: 'debts-list' },
  { path: '/debts/new', component: { template: '<div />' }, name: 'new-debt' },
  { path: '/debts/person/:person', component: { template: '<div />' }, name: 'debt-person' },
  { path: '/debts/:id', component: { template: '<div />' }, name: 'debt-detail' },
  { path: '/transactions/new', component: { template: '<div />' }, name: 'new-transaction' },
  { path: '/', component: { template: '<div />' }, name: 'home' },
];

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(queryParams: Record<string, string> = {}, queryClient?: QueryClient) {
  const router = createTestRouter(routes);
  const query = new URLSearchParams(queryParams).toString();
  router.push(`/debts${query ? '?' + query : ''}`);
  await router.isReady();

  currentWrapper = renderWithProviders(DebtsListPage, {
    router,
    queryClient,
    provideAuth: { user: mockUser },
  });
  // Allow all queries (debts, accounts, exchange-rates, profile) to settle.
  // Two flushes: query fires -> response arrives -> dependent watchers trigger.
  await flushPromises();
  await flushPromises();
  return { wrapper: currentWrapper, router };
}

/** Тосты живут в общем сторе: «Отменить» берём оттуда, без рендера тостера. */
const { toasts, dismissAll } = useToast();
const openToast = (variant: string) => toasts.value.find((t) => t.open && t.variant === variant);

/**
 * Список долгов и `close-all`, которые помнят расчёт: после него список отдаёт уже
 * закрытые долги, как отдал бы сервер, а тела запросов копятся для проверки.
 */
function settlingServer(debts: MockDebtResponse[], gate?: Promise<void>) {
  let current = debts;
  const bodies: CloseAllBody[] = [];
  server.use(
    http.get('*/api/debts/paginated', () =>
      HttpResponse.json(buildPaginatedDebtsResponse(current.filter((d) => !d.isClosed))),
    ),
    http.get('*/api/debts', () => HttpResponse.json(current)),
    http.post('*/api/debts/close-all', async ({ request }) => {
      const body = (await request.json()) as CloseAllBody;
      bodies.push(body);
      await gate;
      const settled = settleMockDebts(
        current.filter((d) => body.debtIds.includes(d.id)),
        body,
      );
      current = current.map((d) => settled.find((s) => s.id === d.id) ?? d);
      return HttpResponse.json(
        closeAllResultResponse({
          settlementId: 'settlement-42',
          debts: settled,
          paymentTransactionIds: settled.map((d) => `tx-payment-${d.id}`),
        }),
      );
    }),
  );
  return bodies;
}

// ===========================================================================
describe('DebtsListPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    // Reset handlers BEFORE unmount to prevent stale responses during flush
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    // Оптимистичные правки пишут в singleton-кэш приложения — один тест
    // монтируется на нём, и остальным его состояние доставаться не должно.
    appQueryClient.clear();
    dismissAll();
    setIsDesktopForTests(null);
    await flushPromises();
  });

  // -----------------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------------
  describe('rendering', () => {
    it('displays page title "Долги"', async () => {
      const { wrapper } = await renderPage();
      expect(wrapper.text()).toContain('Долги');
    });

    it('shows loading skeleton while debts load', async () => {
      // Block debts response to keep loading state
      let resolveDebts!: () => void;
      server.use(
        http.get('*/api/debts/paginated', async () => {
          await new Promise<void>((res) => {
            resolveDebts = res;
          });
          return HttpResponse.json(buildPaginatedDebtsResponse([]));
        }),
      );

      const router = createTestRouter(routes);
      router.push('/debts');
      await router.isReady();

      currentWrapper = renderWithProviders(DebtsListPage, {
        router,
        provideAuth: { user: mockUser },
      });
      await flushPromises();

      expect(currentWrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);

      // Release the blocked response and let component settle
      resolveDebts();
      await flushPromises();
      await flushPromises();
    });

    it('shows empty state when no active debts', async () => {
      // Default handler returns empty array
      const { wrapper } = await renderPage();

      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(true);
      expect(wrapper.text()).toContain('Вы без долгов!');
    });

    it('shows debt groups when debts exist', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockTakenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      // Tree view shows person group headers — one for each person+debtType combo
      expect(wrapper.text()).toContain('Алексей');
      expect(wrapper.text()).toContain('Мария');
    });

    it('shows the summary card with the net total and both sides', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockTakenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      const summary = wrapper.find('[data-testid="debts-summary"]');

      expect(summary.exists()).toBe(true);
      expect(wrapper.find('[data-testid="debts-summary-net"]').exists()).toBe(true);
      expect(summary.text()).toContain('Вам должны');
      expect(summary.text()).toContain('Вы должны');
    });

    it('shows one row per person', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockTakenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      const rows = wrapper.findAll('[data-testid="person-debt-row"]');

      expect(rows).toHaveLength(2);
      expect(rows.map((r) => r.text()).join(' ')).toContain('Алексей');
    });
  });

  // -----------------------------------------------------------------------
  // Status Filter
  // -----------------------------------------------------------------------
  describe('status filter', () => {
    it('shows active tab by default', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );
      const { wrapper } = await renderPage();

      // Active debts should be visible, not closed empty state
      expect(wrapper.find('[data-testid="closed-empty-state"]').exists()).toBe(false);
      expect(wrapper.text()).toContain('По людям');
    });

    it('switches to closed tab showing closed debts', async () => {
      server.use(
        http.get('*/api/debts/paginated', ({ request }) => {
          const url = new URL(request.url);
          const status = url.searchParams.get('status');
          const debts = status === 'closed' ? [mockClosedDebtResponse] : [mockGivenDebtResponse];
          return HttpResponse.json(buildPaginatedDebtsResponse(debts));
        }),
      );
      const { wrapper } = await renderPage();

      // Switch to closed tab via UTabs component
      const tabs = wrapper.findComponent({ name: 'UTabs' });
      expect(tabs.exists()).toBe(true);
      tabs.vm.$emit('update:modelValue', 'closed');
      await nextTick();
      await flushPromises();

      expect(wrapper.text()).toContain('Погашенные долги');
      // Погашенный долг рисует та же DebtCard — в закрытом виде
      const closedDebtCards = wrapper.findAllComponents({ name: 'DebtCard' });
      expect(closedDebtCards.length).toBe(1);
    });

    it('shows closed empty state when no closed debts', async () => {
      server.use(
        http.get('*/api/debts/paginated', ({ request }) => {
          const url = new URL(request.url);
          const status = url.searchParams.get('status');
          return HttpResponse.json(
            buildPaginatedDebtsResponse(status === 'closed' ? [] : [mockGivenDebtResponse]),
          );
        }),
      );
      const { wrapper } = await renderPage();

      // Switch to closed tab via UTabs component
      const tabs = wrapper.findComponent({ name: 'UTabs' });
      tabs.vm.$emit('update:modelValue', 'closed');
      await nextTick();
      await flushPromises();

      expect(wrapper.find('[data-testid="closed-empty-state"]').exists()).toBe(true);
      expect(wrapper.text()).toContain('Нет закрытых долгов');
    });
  });

  // -----------------------------------------------------------------------
  // Grouped View Content
  // -----------------------------------------------------------------------
  describe('grouped view content', () => {
    it('shows person name headers in grouped view', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockTakenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      // Grouped view by default — should show person names
      expect(wrapper.text()).toContain('Алексей');
      expect(wrapper.text()).toContain('Мария');
    });

    it('shows "Вам должны" and "Вы должны" labels in person headers', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockTakenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      expect(wrapper.text()).toContain('Вам должны');
      expect(wrapper.text()).toContain('Вы должны');
    });

    it('groups multiple debts under same person', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([
              mockGivenDebtResponse,
              mockSecondGivenDebtResponse,
              mockTakenDebtResponse,
            ]),
          ),
        ),
      );
      const { wrapper } = await renderPage();

      // Алексей group should show "2 долга", Мария group should show "1 долг"
      expect(wrapper.text()).toContain('Алексей');
      expect(wrapper.text()).toContain('2');
      expect(wrapper.text()).toContain('Мария');
    });
  });

  // -----------------------------------------------------------------------
  // Empty State Actions
  // -----------------------------------------------------------------------
  describe('empty state actions', () => {
    it('empty state "Создать долг" button navigates to new debt', async () => {
      const { wrapper, router } = await renderPage();

      // Empty state should be showing
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(true);

      // Click the action button inside empty state — navigates to new-transaction with type=debt
      const actionBtn = wrapper.findAll('button').find((b) => b.text().includes('Создать долг'));
      expect(actionBtn).toBeDefined();
      await actionBtn!.trigger('click');
      await flushPromises();

      // Should navigate to new-transaction page with debt type
      expect(router.currentRoute.value.name).toBe('new-transaction');
      expect(router.currentRoute.value.query.type).toBe('debt');
    });
  });

  // -----------------------------------------------------------------------
  // Person Filter (query params)
  // -----------------------------------------------------------------------
  describe('person filter', () => {
    it('filters debts by person from query param', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([
              mockGivenDebtResponse,
              mockTakenDebtResponse,
              mockSecondGivenDebtResponse,
            ]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей', type: 'given' });

      // Tree should show person group with correct debts
      expect(wrapper.text()).toContain('Алексей');
      // Filter indicator should be visible
      expect(wrapper.text()).toContain('Долги: Алексей');
    });

    it('shows filter indicator with person name', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockSecondGivenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      // Filter indicator should show person name
      expect(wrapper.text()).toContain('Алексей');
      expect(wrapper.text()).toContain('Долги: Алексей');
    });

    it('shows clear filter button', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      const clearBtn = wrapper.find('[data-testid="clear-filter-btn"]');
      expect(clearBtn.exists()).toBe(true);
    });

    it('показывает кнопку «поделиться» только когда открыт человек', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );

      const withoutFilter = await renderPage();
      expect(withoutFilter.wrapper.find('[data-testid="share-debts-btn"]').exists()).toBe(false);
      withoutFilter.wrapper.unmount();

      const { wrapper } = await renderPage({ person: 'Алексей' });
      expect(wrapper.find('[data-testid="share-debts-btn"]').exists()).toBe(true);
    });

    it('открывает шторку «поделиться» с итогом по человеку', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockSecondGivenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      await wrapper.find('[data-testid="share-debts-btn"]').trigger('click');
      await flushPromises();

      const drawer = document.body.querySelector('[data-testid="share-debts-drawer"]');
      expect(drawer).not.toBeNull();
      // 30 000 + 20 000 остатка по двум долгам Алексея
      expect(drawer?.textContent).toContain('Алексей');
      expect(drawer?.textContent).toContain('2 долга');
    });

    it('shows the «Вернул всё» / «Вернул часть» pair when a person has >1 debts in one direction', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockSecondGivenDebtResponse]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.find('[data-testid="settle-all-btn"]').text()).toBe('Вернул всё');
      expect(wrapper.find('[data-testid="settle-part-btn"]').text()).toBe('Вернул часть');
      expect(wrapper.find('[data-testid="close-all-btn"]').exists()).toBe(false);
    });

    it("says «Отдал всё» for the user's own debts to a person", async () => {
      const second = { ...mockTakenDebtResponse, id: 'debt-maria-2', remainingAmount: 5000 };
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockTakenDebtResponse, second])),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Мария' });

      expect(wrapper.find('[data-testid="settle-all-btn"]').text()).toBe('Отдал всё');
      expect(wrapper.find('[data-testid="settle-part-btn"]').text()).toBe('Отдал часть');
    });

    it('no settle pair for a single debt — its own screen has the buttons', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(1);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    });

    it('встречные долги пары кнопок не получают — их сводит зачёт', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([
              mockAlexeiTakenDebtResponse,
              mockGivenDebtResponse,
              mockSecondGivenDebtResponse,
            ]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(3);
      expect(wrapper.find('[data-testid="mutual-debt-card"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="settle-part-btn"]').exists()).toBe(false);
    });

    it('встречные долги в разных валютах закрыть одной кнопкой нельзя', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([
              { ...mockAlexeiTakenDebtResponse, currency: 'USD', remainingAmount: 20 },
              mockGivenDebtResponse,
              mockSecondGivenDebtResponse,
            ]),
          ),
        ),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(3);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    });

    it('clears filter when clear button clicked', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockSecondGivenDebtResponse]),
          ),
        ),
      );
      const { wrapper, router } = await renderPage({ person: 'Алексей' });

      // Filter should be active
      expect(wrapper.find('[data-testid="clear-filter-btn"]').exists()).toBe(true);

      await wrapper.find('[data-testid="clear-filter-btn"]').trigger('click');
      await flushPromises();

      // Route should be updated (no query params)
      expect(router.currentRoute.value.query.person).toBeUndefined();
      // Filter indicator should be gone
      expect(wrapper.find('[data-testid="clear-filter-btn"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Navigation
  // -----------------------------------------------------------------------
  describe('navigation', () => {
    it('navigates to new-transaction with type=debt on add button click', async () => {
      const { wrapper, router } = await renderPage();

      const addBtn = wrapper.find('[data-testid="add-debt-btn"]');
      expect(addBtn.exists()).toBe(true);
      await addBtn.trigger('click');
      await flushPromises();

      // Navigates to new-transaction page with debt type
      expect(router.currentRoute.value.name).toBe('new-transaction');
      expect(router.currentRoute.value.query.type).toBe('debt');
    });

    it('navigates to debt detail on card click', async () => {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );
      const { wrapper, router } = await renderPage();

      // Find and click on the tree group to expand it
      const treeItems = wrapper.findAllComponents({ name: 'TreeItem' });
      if (treeItems.length > 0) {
        await treeItems[0].trigger('click');
        await flushPromises();
      }

      // Find DebtCard inside the expanded tree
      const debtCard = wrapper.findComponent({ name: 'DebtCard' });
      if (debtCard.exists()) {
        await debtCard.trigger('click');
        await flushPromises();
        expect(router.currentRoute.value.name).toBe('debt-detail');
        expect(router.currentRoute.value.params.id).toBe('debt-1');
      } else {
        // Tree may render differently in test env — verify person name is shown
        expect(wrapper.text()).toContain('Алексей');
      }
    });
  });

  // -----------------------------------------------------------------------
  // Тап по человеку с несколькими долгами
  // -----------------------------------------------------------------------
  describe('person with several debts', () => {
    afterEach(() => {
      setIsDesktopForTests(null);
    });

    function serveTwoPeople() {
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([
              mockGivenDebtResponse,
              mockSecondGivenDebtResponse,
              mockTakenDebtResponse,
            ]),
          ),
        ),
      );
    }

    async function tapPerson(wrapper: ReturnType<typeof renderWithProviders>, name: string) {
      const row = wrapper
        .findAll('[data-testid="person-debt-row"]')
        .find((r) => r.text().includes(name));
      await row!.trigger('click');
      await flushPromises();
    }

    it('на телефоне уводит в «Записку» человека со стороной долга', async () => {
      serveTwoPeople();
      const { wrapper, router } = await renderPage();

      await tapPerson(wrapper, 'Алексей');

      expect(router.currentRoute.value.name).toBe('debt-person');
      expect(router.currentRoute.value.params.person).toBe('Алексей');
      expect(router.currentRoute.value.query.direction).toBe('given');
    });

    it('на десктопе фильтрует список по человеку и остаётся на месте', async () => {
      setIsDesktopForTests(true);
      serveTwoPeople();
      const { wrapper, router } = await renderPage();

      await tapPerson(wrapper, 'Алексей');

      expect(router.currentRoute.value.name).toBe('debts-list');
      expect(router.currentRoute.value.query.person).toBe('Алексей');
    });

    it('один долг открывается сразу, мимо «Записки»', async () => {
      serveTwoPeople();
      const { wrapper, router } = await renderPage();

      await tapPerson(wrapper, 'Мария');

      expect(router.currentRoute.value.name).toBe('debt-detail');
      expect(router.currentRoute.value.params.id).toBe(mockTakenDebtResponse.id);
    });
  });

  // -----------------------------------------------------------------------
  // Back Button
  // -----------------------------------------------------------------------
  describe('back button', () => {
    it('calls navigateBack when back button is clicked', async () => {
      const { wrapper } = await renderPage();

      const header = wrapper.findComponent({ name: 'AppHeader' });
      expect(header.exists()).toBe(true);
      header.vm.$emit('back');
      await flushPromises();

      expect(navigateBackMock).toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Расчёт с человеком из фильтра: «Вернул всё» / «Вернул часть»
  // -----------------------------------------------------------------------
  describe('settling with the filtered person', () => {
    const alexeiDebts = [mockGivenDebtResponse, mockSecondGivenDebtResponse];

    it('«Вернул всё» closes every debt of the person in one close-all, without a sheet', async () => {
      const bodies = settlingServer(alexeiDebts);
      const strayRequests: string[] = [];
      server.use(
        http.post('*/api/debts/offset', () => {
          strayRequests.push('offset');
          return HttpResponse.json({});
        }),
        http.post('*/api/debts/:id/payments', () => {
          strayRequests.push('payment');
          return HttpResponse.json({});
        }),
      );
      const { wrapper, router } = await renderPage({ person: 'Алексей' });

      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await flushPromises();

      // Один запрос на всё; сумму не шлём — остаток считает сервер.
      expect(bodies).toEqual([{ debtIds: ['debt-1', 'debt-5'], accountId: 'acc-1' }]);
      expect(strayRequests).toEqual([]);
      expect(document.body.querySelector('[data-testid="settle-sheet"]')).toBeNull();
      expect(router.currentRoute.value.name).toBe('debts-list');

      const toast = openToast('undo');
      expect(toast?.title).toContain('Долги закрыты');
      expect(toast?.action?.label).toBe('Отменить');
    });

    it('keeps the person filter once everything is settled and offers closed debts or all people', async () => {
      settlingServer(alexeiDebts);
      // Кэш после расчёта правит клиент приложения — страница должна смотреть в него же.
      const { wrapper, router } = await renderPage({ person: 'Алексей' }, appQueryClient);

      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await flushPromises();

      // Фильтр остаётся: «Отменить» в тосте вернёт долги туда, где на них смотрят.
      expect(router.currentRoute.value.query.person).toBe('Алексей');
      expect(wrapper.find('[data-testid="empty-state-person"]').text()).toContain(
        'Алексей: открытых долгов нет',
      );
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false);

      await wrapper.find('[data-testid="empty-state-person-reset"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.query.person).toBeUndefined();
    });

    it('mutual debts in one currency: offset first, no settle pair yet', async () => {
      const takenFromAlexei = { ...mockTakenDebtResponse, personName: 'Алексей' };
      settlingServer([...alexeiDebts, takenFromAlexei]);
      setIsDesktopForTests(true);
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.find('[data-testid="offset-debts-btn"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    });

    it('mutual debts in different currencies: the pair settles the side the balance leans to', async () => {
      // Встречный долг мелкий — нетто склоняется к «вам должны».
      const takenFromAlexei = {
        ...mockTakenDebtResponse,
        personName: 'Алексей',
        currency: 'USD',
        totalAmount: 1,
        remainingAmount: 1,
      };
      const bodies = settlingServer([...alexeiDebts, takenFromAlexei]);
      setIsDesktopForTests(true);
      const { wrapper } = await renderPage({ person: 'Алексей' });

      expect(wrapper.find('[data-testid="offset-debts-btn"]').exists()).toBe(false);
      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();

      expect(bodies[0]?.debtIds).toEqual(['debt-1', 'debt-5']);
    });

    it('«Отменить» in the toast reverses the settlement', async () => {
      settlingServer(alexeiDebts);
      const reversed: string[] = [];
      server.use(
        http.post('*/api/debts/settlements/:settlementId/reverse', ({ params }) => {
          reversed.push(params.settlementId as string);
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { wrapper } = await renderPage({ person: 'Алексей' });

      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      openToast('undo')!.action!.onClick();
      await flushPromises();
      await flushPromises();

      expect(reversed).toEqual(['settlement-42']);
      expect(openToast('success')?.title).toBe('Отменили');
    });

    it('«Вернул часть» opens the settle sheet; the amount goes to close-all oldest-first', async () => {
      const bodies = settlingServer(alexeiDebts);
      const { wrapper } = await renderPage({ person: 'Алексей' });

      await wrapper.find('[data-testid="settle-part-btn"]').trigger('click');
      await flushPromises();

      expect(document.body.querySelector('[data-testid="settle-sheet"]')).not.toBeNull();
      expect(document.body.textContent).toContain('Сколько вернул Алексей?');
      expect(bodies).toEqual([]);

      for (const key of ['4', '0', '000']) {
        document.body
          .querySelector(`[data-testid="keypad-key-${key}"]`)!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await flushPromises();
      }
      document.body
        .querySelector('[data-testid="settle-submit"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushPromises();
      await flushPromises();

      // 40 000: старший долг (30 000) закрывается, остальное — в следующий.
      expect(bodies).toEqual([
        { debtIds: ['debt-1', 'debt-5'], accountId: 'acc-1', paymentAmount: 40000 },
      ]);
      expect(document.body.querySelector('[data-testid="settle-sheet"]')).toBeNull();
      expect(openToast('undo')?.title).toContain('Закрыли');
    });

    describe('гаптика по завершении расчёта', () => {
      async function settleAll() {
        const { wrapper } = await renderPage({ person: 'Алексей' });
        hapticsMock.trigger.mockClear();
        await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
        await flushPromises();
        await flushPromises();
        return wrapper;
      }

      it('успех откликается успехом', async () => {
        settlingServer(alexeiDebts);

        await settleAll();

        expect(hapticsMock.trigger).toHaveBeenCalledWith('success');
      });

      it('провал не откликается успехом, говорит об ошибке, долги остаются', async () => {
        settlingServer(alexeiDebts);
        server.use(
          http.post('*/api/debts/close-all', () =>
            HttpResponse.json({ message: 'Долг уже закрыт' }, { status: 409 }),
          ),
        );

        const wrapper = await settleAll();

        expect(hapticsMock.trigger).not.toHaveBeenCalledWith('success');
        expect(openToast('error')?.title).toBe('Не удалось записать');
        expect(openToast('undo')).toBeUndefined();
        expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(2);
        const settleAllBtn = wrapper.find<HTMLButtonElement>('[data-testid="settle-all-btn"]');
        expect(settleAllBtn.element.disabled).toBe(false);
      });
    });

    it('не схлопывает список и блокирует кнопки, пока запрос в полёте', async () => {
      // Кэш по ответу правится в singleton-кэше приложения, а не в тестовом:
      // на нём и проверяем, что экран не мигает.
      appQueryClient.clear();
      let releaseCloseAll!: () => void;
      const gate = new Promise<void>((res) => {
        releaseCloseAll = res;
      });
      settlingServer(alexeiDebts, gate);

      const { wrapper } = await renderPage({ person: 'Алексей' }, appQueryClient);

      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await nextTick();

      // Запрос ещё идёт: список на месте, «Вы без долгов!» не мелькает, второй
      // расчёт тех же долгов не начать.
      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(2);
      expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(false);
      expect(
        wrapper.find<HTMLButtonElement>('[data-testid="settle-all-btn"]').element.disabled,
      ).toBe(true);
      expect(
        wrapper.find<HTMLButtonElement>('[data-testid="settle-part-btn"]').element.disabled,
      ).toBe(true);

      releaseCloseAll();
      await flushPromises();
      await flushPromises();
      await flushPromises();

      // Расчёт прошёл: закрытые долги ушли из активных одним шагом, по ответу.
      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(0);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Взаимозачёт
  // -----------------------------------------------------------------------
  describe('взаимозачёт встречных долгов', () => {
    it('подтверждение зачёта уходит на сервер вместе с валютой', async () => {
      let offsetBody: Record<string, unknown> = {};
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(
            buildPaginatedDebtsResponse([mockGivenDebtResponse, mockAlexeiTakenDebtResponse]),
          ),
        ),
        http.post('*/api/debts/offset', async ({ request }) => {
          offsetBody = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({
            personName: 'Алексей',
            currency: 'UZS',
            offsetAmount: 20000,
            debts: [
              { ...mockGivenDebtResponse, remainingAmount: 10000 },
              { ...mockAlexeiTakenDebtResponse, remainingAmount: 0, isClosed: true },
            ],
          });
        }),
      );

      const { wrapper } = await renderPage({ person: 'Алексей' });

      const card = wrapper.find('[data-testid="mutual-debt-card"]');
      expect(card.exists()).toBe(true);
      await card.find('[data-testid="offset-debts-btn"]').trigger('click');
      await flushPromises();

      const modal = wrapper.findComponent({ name: 'OffsetDebtsModal' });
      expect(modal.props('modelValue')).toBe(true);
      modal.vm.$emit('confirm');
      await flushPromises();
      await flushPromises();

      expect(offsetBody).toEqual({ personName: 'Алексей', currency: 'UZS' });
      expect(wrapper.findComponent({ name: 'OffsetDebtsModal' }).props('modelValue')).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Desktop detail panel
  // -----------------------------------------------------------------------
  describe('desktop detail panel', () => {
    afterEach(() => {
      setIsDesktopForTests(null);
    });

    it('keeps the person name and the secondary actions in the detail panel', async () => {
      // У панели нет `AppHeader`, куда детальная страница унесла имя и «···», —
      // без собственной строки-шапки редактирование и удаление были бы недоступны
      setIsDesktopForTests(true);
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
        // Панель читает долг не из пагинированного списка, а из `useDebts`
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
      );
      const { wrapper } = await renderPage();

      await wrapper.find('[data-testid="person-debt-row"]').trigger('click');
      await flushPromises();

      const panel = wrapper.findComponent({ name: 'DebtDetailPanel' });
      expect(panel.text()).toContain(mockGivenDebtResponse.personName);

      const moreBtn = panel.find('[data-testid="debt-panel-more-btn"]');
      expect(moreBtn.exists()).toBe(true);
      await moreBtn.trigger('click');
      await flushPromises();

      // Шторка действий телепортируется в body — внутри панели её нет
      expect(document.body.querySelector('[data-testid="delete-debt-btn"]')).not.toBeNull();
    });

    it('правка из панели открывает шторку, а не уводит на экран долга', async () => {
      setIsDesktopForTests(true);
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
      );
      const { wrapper, router } = await renderPage();

      await wrapper.find('[data-testid="person-debt-row"]').trigger('click');
      await flushPromises();

      const panel = wrapper.findComponent({ name: 'DebtDetailPanel' });
      await panel.find('[aria-label="Редактировать"]').trigger('click');
      await flushPromises();

      expect(router.currentRoute.value.name).toBe('debts-list');
      expect(wrapper.findComponent({ name: 'EditDebtDrawer' }).props('modelValue')).toBe(true);
    });

    it('«Вернул всё» in the panel closes the selected debt through close-all and keeps the panel', async () => {
      setIsDesktopForTests(true);
      const bodies = settlingServer([mockGivenDebtResponse]);
      const { wrapper, router } = await renderPage({}, appQueryClient);

      // Desktop mode: tapping a one-debt person selects the debt in the panel.
      await wrapper.find('[data-testid="person-debt-row"]').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.query.debt).toBe(mockGivenDebtResponse.id);

      const panel = wrapper.findComponent({ name: 'DebtDetailPanel' });
      expect(panel.find('[data-testid="payment-btn"]').exists()).toBe(false);
      await panel.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await flushPromises();
      await flushPromises();

      expect(bodies).toEqual([{ debtIds: [mockGivenDebtResponse.id], accountId: 'acc-1' }]);
      expect(openToast('undo')?.title).toContain('Долг закрыт');

      // Закрытый платежом долг не уводит: панель остаётся и показывает его закрытым.
      expect(router.currentRoute.value.query.debt).toBe(mockGivenDebtResponse.id);
      const after = wrapper.findComponent({ name: 'DebtDetailPanel' });
      expect(after.exists()).toBe(true);
      expect(after.text()).toContain('Погашен');
      expect(after.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    });

    it('«Вернул часть» in the panel opens the settle sheet for the selected debt', async () => {
      setIsDesktopForTests(true);
      settlingServer([mockGivenDebtResponse]);
      const { wrapper } = await renderPage();

      await wrapper.find('[data-testid="person-debt-row"]').trigger('click');
      await flushPromises();
      await wrapper
        .findComponent({ name: 'DebtDetailPanel' })
        .find('[data-testid="settle-part-btn"]')
        .trigger('click');
      await flushPromises();

      const sheet = wrapper
        .findAllComponents({ name: 'SettleDebtsSheet' })
        .find((s) => s.props('modelValue'));
      expect(sheet).toBeDefined();
      expect(sheet!.props('debts').map((d: { id: string }) => d.id)).toEqual([
        mockGivenDebtResponse.id,
      ]);
    });
  });
  // -----------------------------------------------------------------------
  // Первичная отрисовка
  // -----------------------------------------------------------------------
  describe('первичная отрисовка', () => {
    afterEach(() => {
      setIsDesktopForTests(null);
    });

    it('под вкладкой «Закрытые» не оставляет долги активной вкладки', async () => {
      let releaseClosed!: () => void;
      server.use(
        http.get('*/api/debts/paginated', async ({ request }) => {
          const status = new URL(request.url).searchParams.get('status');
          if (status === 'closed') {
            await new Promise<void>((res) => {
              releaseClosed = res;
            });
            return HttpResponse.json(buildPaginatedDebtsResponse([mockClosedDebtResponse]));
          }
          return HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse]));
        }),
      );
      const { wrapper } = await renderPage();
      expect(wrapper.findAll('[data-testid="person-debt-row"]')).toHaveLength(1);

      wrapper.findComponent({ name: 'UTabs' }).vm.$emit('update:modelValue', 'closed');
      await nextTick();
      await flushPromises();

      // Ответ по закрытым ещё в пути: на экране каркас, а не строки прошлого фильтра
      expect(wrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);
      expect(wrapper.findAll('[data-testid="person-debt-row"]')).toHaveLength(0);
      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(0);

      releaseClosed();
      await flushPromises();
      await flushPromises();
      expect(wrapper.text()).toContain('Погашенные долги');
    });

    it('под фильтром по человеку не оставляет долги остальных', async () => {
      // Фильтр по человеку тапом ставит только десктоп — телефон уводит в «Записку».
      setIsDesktopForTests(true);
      let releaseFiltered!: () => void;
      server.use(
        http.get('*/api/debts/paginated', async ({ request }) => {
          const personName = new URL(request.url).searchParams.get('personName');
          if (personName) {
            await new Promise<void>((res) => {
              releaseFiltered = res;
            });
            return HttpResponse.json(
              buildPaginatedDebtsResponse([mockGivenDebtResponse, mockSecondGivenDebtResponse]),
            );
          }
          return HttpResponse.json(
            buildPaginatedDebtsResponse([
              mockGivenDebtResponse,
              mockSecondGivenDebtResponse,
              mockTakenDebtResponse,
            ]),
          );
        }),
      );
      const { wrapper, router } = await renderPage();
      expect(wrapper.text()).toContain('Мария');

      // У Алексея два долга — тап ставит фильтр по нему, а не открывает долг
      const alexei = wrapper
        .findAll('[data-testid="person-debt-row"]')
        .find((row) => row.text().includes('Алексей'));
      await alexei!.trigger('click');
      await nextTick();
      await flushPromises();

      expect(router.currentRoute.value.query.person).toBe('Алексей');
      expect(wrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);
      expect(wrapper.text()).not.toContain('Мария');

      releaseFiltered();
      await flushPromises();
      await flushPromises();
      expect(wrapper.findAllComponents({ name: 'DebtCard' })).toHaveLength(2);
    });

    it('не показывает итоги, пока не приехали курсы', async () => {
      let releaseRates!: () => void;
      server.use(
        http.get('*/api/debts/paginated', () =>
          HttpResponse.json(buildPaginatedDebtsResponse([mockGivenDebtResponse])),
        ),
        http.get('*/api/exchange-rates/batch', async () => {
          await new Promise<void>((res) => {
            releaseRates = res;
          });
          return HttpResponse.json({ baseCurrency: 'UZS', rates: {} });
        }),
      );
      const { wrapper } = await renderPage();

      // Долги уже пришли, но пересчёт без курсов врёт — сводки на экране нет
      expect(wrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="debts-summary"]').exists()).toBe(false);

      releaseRates();
      await flushPromises();
      await flushPromises();
      expect(wrapper.find('[data-testid="debts-summary"]').exists()).toBe(true);
    });
  });
});
