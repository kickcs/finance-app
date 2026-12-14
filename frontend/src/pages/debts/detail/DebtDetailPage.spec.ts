import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import type { QueryClient } from '@tanstack/vue-query';
import {
  renderWithProviders,
  mockUser,
  createTestRouter,
  createTestQueryClient,
} from '@/test/test-utils';
import { debtQueryKeys, debtsApi } from '@/entities/debt';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import DebtDetailPage from './DebtDetailPage.vue';
import {
  mockGivenDebtResponse,
  mockTakenDebtResponse,
  mockClosedDebtResponse,
  mockOverdueDebtResponse,
  closeAllResultResponse,
  settleMockDebts,
  type CloseAllBody,
  type MockDebtResponse,
} from '@/test/mocks/handlers/debts';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { formatCurrency } from '@/shared/lib/format/currency';
import { queryClient as appQueryClient } from '@/shared/api/queryClient';
import { useToast } from '@/shared/lib/composables/useToast';

// Mock app router — vi.hoisted runs before vi.mock hoisting
const { goBackOrMock } = vi.hoisted(() => ({
  goBackOrMock: vi.fn(),
}));
vi.mock('@/app/router', () => ({
  goBackOr: goBackOrMock,
  transitionName: { value: 'fade' },
  resetOnboardingVerified: vi.fn(),
}));

// SettleDebtsSheet и DebtActionsSheet рендерят настоящую vaul-шторку; закрытие роняет
// jsdom на чтении style отсоединённого узла — см. комментарий в стабе.
vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

// ---------------------------------------------------------------------------

const routes = [
  { path: '/debts/:id', component: DebtDetailPage, name: 'debt-detail' },
  { path: '/debts', component: { template: '<div />' }, name: 'debts-list' },
  { path: '/', component: { template: '<div />' }, name: 'home' },
];

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;
let currentRouter: ReturnType<typeof createTestRouter> | null = null;

async function renderPage(
  debtId: string,
  options: { query?: string; queryClient?: QueryClient } = {},
) {
  const router = createTestRouter(routes);
  currentRouter = router;
  router.push(`/debts/${debtId}${options.query ? `?${options.query}` : ''}`);
  await router.isReady();

  currentWrapper = renderWithProviders(DebtDetailPage, {
    router,
    queryClient: options.queryClient,
    provideAuth: { user: mockUser },
  });
  // Allow all queries (debts, accounts) to settle.
  // Two flushes: query fires → response arrives → dependent watchers trigger.
  await flushPromises();
  await flushPromises();
  return currentWrapper;
}

/** Содержимое шторки действий телепортируется в body — внутри wrapper его нет */
function findInBody(selector: string): HTMLElement | null {
  return document.body.querySelector(selector);
}

async function clickInBody(selector: string) {
  const el = findInBody(selector);
  if (!el) throw new Error(`Не найдено в body: ${selector}`);
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await flushPromises();
}

/** Тосты живут в общем сторе: «Отменить» берём оттуда, без рендера тостера. */
const { toasts, dismissAll } = useToast();
const openToast = (variant: string) => toasts.value.find((t) => t.open && t.variant === variant);

/**
 * `close-all` с записью тел запросов. Ответ считает `settleMockDebts`, а `onSettled`
 * даёт тесту подменить то, что дальше отдаёт список долгов.
 */
function captureCloseAll(
  debt: MockDebtResponse,
  onSettled?: (settled: MockDebtResponse[]) => void,
): CloseAllBody[] {
  const bodies: CloseAllBody[] = [];
  server.use(
    http.post('*/api/debts/close-all', async ({ request }) => {
      const body = (await request.json()) as CloseAllBody;
      bodies.push(body);
      const settled = settleMockDebts([debt], body);
      onSettled?.(settled);
      return HttpResponse.json(
        closeAllResultResponse({
          settlementId: 'settlement-7',
          debts: settled,
          paymentTransactionIds: [`tx-payment-${debt.id}`],
        }),
      );
    }),
  );
  return bodies;
}

async function pressKeys(...keys: string[]) {
  for (const key of keys) await clickInBody(`[data-testid="keypad-key-${key}"]`);
}

// ===========================================================================
describe('DebtDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    // Reset handlers BEFORE unmount to prevent stale responses during flush
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    currentRouter = null;
    dismissAll();
    // Расчёт правит singleton-кэш приложения — следующему тесту он чужой.
    appQueryClient.clear();
    await flushPromises();
  });

  // -----------------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------------
  describe('rendering', () => {
    it('shows loading state while debts load', async () => {
      // Block the debts response so loading state stays visible
      let resolveDebts!: () => void;
      server.use(
        http.get('*/api/debts', async () => {
          await new Promise<void>((res) => {
            resolveDebts = res;
          });
          return HttpResponse.json([mockGivenDebtResponse]);
        }),
      );

      const router = createTestRouter(routes);
      router.push(`/debts/${mockGivenDebtResponse.id}`);
      await router.isReady();

      currentWrapper = renderWithProviders(DebtDetailPage, {
        router,
        provideAuth: { user: mockUser },
      });
      await flushPromises();

      expect(currentWrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);

      // Release response and let component settle
      resolveDebts();
      await flushPromises();
      await flushPromises();
    });

    it('shows not found state for nonexistent debt id', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([])));
      const wrapper = await renderPage('nonexistent-id');

      expect(wrapper.find('[data-testid="not-found"]').exists()).toBe(true);
      expect(wrapper.text()).toContain('Долг не найден');
    });

    it('не показывает «Долг не найден», пока обновляется кэш без этого долга', async () => {
      // Кэш от прошлого визита долга ещё не знает, и список едет фоном —
      // заглушка «не найден» здесь была бы ответом раньше вопроса.
      let releaseDebts!: () => void;
      server.use(
        http.get('*/api/debts', async () => {
          await new Promise<void>((res) => {
            releaseDebts = res;
          });
          return HttpResponse.json([mockGivenDebtResponse]);
        }),
      );

      const queryClient = createTestQueryClient();
      queryClient.setQueryData(debtQueryKeys.list(mockUser.id), []);

      const router = createTestRouter(routes);
      router.push(`/debts/${mockGivenDebtResponse.id}`);
      await router.isReady();

      currentWrapper = renderWithProviders(DebtDetailPage, {
        router,
        queryClient,
        provideAuth: { user: mockUser },
      });
      await flushPromises();

      expect(currentWrapper.find('[data-testid="not-found"]').exists()).toBe(false);
      expect(currentWrapper.find('[data-testid="debt-loading"]').exists()).toBe(true);

      releaseDebts();
      await flushPromises();
      await flushPromises();

      expect(currentWrapper.find('[data-testid="not-found"]').exists()).toBe(false);
      expect(currentWrapper.text()).toContain('Алексей');
    });

    it('первый заход рисует долг из списка главной, не дожидаясь полного списка', async () => {
      // Без этого экран снимался со спиннером, и сумме в переходе с главной не во что было перетечь.
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const queryClient = createTestQueryClient();
      await queryClient.fetchQuery({
        queryKey: debtQueryKeys.list(mockUser.id, 'active'),
        queryFn: () => debtsApi.getAll('active'),
      });

      let releaseDebts!: () => void;
      server.use(
        http.get('*/api/debts', async () => {
          await new Promise<void>((res) => {
            releaseDebts = res;
          });
          return HttpResponse.json([mockGivenDebtResponse]);
        }),
      );

      const router = createTestRouter(routes);
      router.push(`/debts/${mockGivenDebtResponse.id}`);
      await router.isReady();

      currentWrapper = renderWithProviders(DebtDetailPage, {
        router,
        queryClient,
        provideAuth: { user: mockUser },
      });
      await flushPromises();

      expect(currentWrapper.find('[data-testid="debt-loading"]').exists()).toBe(false);
      expect(currentWrapper.text()).toContain('Я дал в долг');

      releaseDebts();
      await flushPromises();
      await flushPromises();
    });

    it('shows debt person name in header', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      expect(wrapper.text()).toContain('Алексей');
    });
  });

  // -----------------------------------------------------------------------
  // Active Debt (given, partially paid)
  // -----------------------------------------------------------------------
  describe('active debt (given, partially paid)', () => {
    beforeEach(() => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
    });

    it('shows "Я дал в долг" label', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(wrapper.text()).toContain('Я дал в долг');
    });

    it('shows remaining amount', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      // remaining_amount = 30000, formatted as UZS
      expect(wrapper.text()).toContain('30');
      expect(wrapper.text()).toContain('Осталось');
    });

    it('shows "Погашено" with paid amount in the progress meter', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      // paid = 50000 - 30000 = 20000; the meter replaces the old breakdown card
      const meter = wrapper.find('[data-testid="debt-meter"]');
      expect(meter.exists()).toBe(true);
      expect(meter.text()).toContain('Погашено');
      expect(meter.text()).toContain('20');
    });

    it('does not show a fee row when the debt has no transfer fee', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(wrapper.find('[data-testid="debt-fee-row"]').exists()).toBe(false);
    });

    it('shows the progress meter at 40%', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      // (50000 - 30000) / 50000 = 40%
      const meter = wrapper.find('[data-testid="debt-meter"]');
      expect(meter.text()).toContain('40%');
    });

    it('shows the total debt amount in the progress meter', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      const meter = wrapper.find('[data-testid="debt-meter"]');
      expect(meter.text()).toContain('50');
    });

    it('shows «Вернул всё» and «Вернул часть» instead of a single payment button', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(wrapper.find('[data-testid="settle-all-btn"]').text()).toBe('Вернул всё');
      expect(wrapper.find('[data-testid="settle-part-btn"]').text()).toBe('Вернул часть');
      expect(wrapper.find('[data-testid="payment-btn"]').exists()).toBe(false);
    });

    it('genders the verb by the person: «Вернула всё» for Мария', async () => {
      server.use(
        http.get('*/api/debts', () =>
          HttpResponse.json([
            { ...mockGivenDebtResponse, personName: 'Мария', name: 'Долг от Мария' },
          ]),
        ),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(wrapper.find('[data-testid="settle-all-btn"]').text()).toBe('Вернула всё');
      expect(wrapper.find('[data-testid="settle-part-btn"]').text()).toBe('Вернула часть');
    });

    it('shows delete button inside the "more" menu', async () => {
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      // Удаление и скрытие суммы живут в шторке «···», а не на первом экране
      expect(findInBody('[data-testid="delete-debt-btn"]')).toBeNull();

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      expect(findInBody('[data-testid="delete-debt-btn"]')).not.toBeNull();
      // Отменять нечего, пока долг не закрыт
      expect(findInBody('[data-testid="reopen-debt-btn"]')).toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // Active Debt (taken, full amount)
  // -----------------------------------------------------------------------
  describe('active debt (taken, full amount)', () => {
    beforeEach(() => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockTakenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
    });

    it('shows "Я взял в долг" label', async () => {
      const wrapper = await renderPage(mockTakenDebtResponse.id);
      expect(wrapper.text()).toContain('Я взял в долг');
    });

    it('shows full remaining amount', async () => {
      const wrapper = await renderPage(mockTakenDebtResponse.id);
      // remaining_amount = 100000
      expect(wrapper.text()).toContain('100');
      expect(wrapper.text()).toContain('Осталось');
    });

    it('hides the progress meter entirely when there is nothing to break down', async () => {
      const wrapper = await renderPage(mockTakenDebtResponse.id);
      // Нетронутый долг: paid=0, forgiven=0 — метру нечего показывать
      expect(wrapper.find('[data-testid="debt-meter"]').exists()).toBe(false);
      expect(wrapper.text()).not.toContain('Погашено');
    });

    it('shows due date', async () => {
      const wrapper = await renderPage(mockTakenDebtResponse.id);
      expect(wrapper.text()).toContain('Дата возврата');
    });

    it('speaks for the user on a taken debt: «Отдал всё» / «Отдал часть»', async () => {
      const wrapper = await renderPage(mockTakenDebtResponse.id);
      expect(wrapper.find('[data-testid="settle-all-btn"]').text()).toBe('Отдал всё');
      expect(wrapper.find('[data-testid="settle-part-btn"]').text()).toBe('Отдал часть');
    });
  });

  // -----------------------------------------------------------------------
  // Closed Debt
  // -----------------------------------------------------------------------
  describe('closed debt', () => {
    beforeEach(() => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockClosedDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
    });

    it('shows "Погашен" badge', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      expect(wrapper.text()).toContain('Погашен');
    });

    it('shows "Сумма" instead of "Осталось"', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      expect(wrapper.text()).toContain('Сумма');
      expect(wrapper.text()).not.toContain('Осталось');
    });

    it('does NOT show the pay-all / pay-part buttons', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="settle-part-btn"]').exists()).toBe(false);
    });

    it('offers neither forgiving nor working off in the actions sheet', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      expect(findInBody('[data-testid="forgive-debt-btn"]')).toBeNull();
      expect(findInBody('[data-testid="work-debt-btn"]')).toBeNull();
    });

    it('keeps "Удалить долг" in the actions sheet for a closed debt too', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      // Закрытый долг платить нечем, но скрыть сумму и удалить его можно —
      // из той же шторки «···», а не отдельной карточкой внизу страницы
      expect(findInBody('[data-testid="delete-debt-btn"]')).toBeNull();

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      const deleteBtn = findInBody('[data-testid="delete-debt-btn"]');
      expect(deleteBtn).not.toBeNull();
      expect(deleteBtn?.textContent).toContain('Удалить долг');
    });

    it('offers "Отменить закрытие" in the actions sheet', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      const reopenBtn = findInBody('[data-testid="reopen-debt-btn"]');
      expect(reopenBtn).not.toBeNull();
      expect(reopenBtn?.textContent).toContain('Отменить закрытие');
    });

    it('reopens the debt through POST /debts/:id/reopen after confirmation', async () => {
      const reopenSpy = vi.fn();
      server.use(
        http.post('*/api/debts/:id/reopen', ({ params }) => {
          reopenSpy(params.id);
          return HttpResponse.json({
            ...mockClosedDebtResponse,
            isClosed: false,
            closedAt: null,
            closeTransactionId: null,
            remainingAmount: mockClosedDebtResponse.totalAmount,
          });
        }),
      );

      const wrapper = await renderPage(mockClosedDebtResponse.id);
      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="reopen-debt-btn"]');
      await clickInBody('[data-testid="confirm-reopen-btn"]');
      await flushPromises();

      expect(reopenSpy).toHaveBeenCalledWith(mockClosedDebtResponse.id);
    });

    it('hides the meter when the debt was simply paid in full', async () => {
      const wrapper = await renderPage(mockClosedDebtResponse.id);
      // remaining=0, forgiven=0 → сплошная полоса и подпись, дословно
      // повторяющая «Сумма долга» из заголовка: показывать нечего
      expect(wrapper.find('[data-testid="debt-meter"]').exists()).toBe(false);
      // The old UProgressBar component is fully replaced by DebtProgressMeter
      const progressBars = wrapper.findAllComponents({ name: 'UProgressBar' });
      expect(progressBars.length).toBe(0);
    });

    it('shows the meter when part of a closed debt was forgiven', async () => {
      // Часть отдали, часть простили — способ закрытия долга виден только здесь
      server.use(
        http.get('*/api/debts', () =>
          HttpResponse.json([
            { ...mockClosedDebtResponse, forgivenAmount: 5000, remainingAmount: 0 },
          ]),
        ),
      );

      const wrapper = await renderPage(mockClosedDebtResponse.id);
      const meter = wrapper.find('[data-testid="debt-meter"]');

      expect(meter.exists()).toBe(true);
      expect(meter.text()).toContain('прощено');
      expect(meter.find('[data-segment="forgiven"]').exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Overdue Debt
  // -----------------------------------------------------------------------
  describe('overdue debt', () => {
    beforeEach(() => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockOverdueDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
    });

    it('shows the "Просрочено" badge in the hero', async () => {
      const wrapper = await renderPage(mockOverdueDebtResponse.id);
      expect(wrapper.find('[data-testid="debt-hero"]').text()).toContain('Просрочено');
    });
  });

  // -----------------------------------------------------------------------
  // Debt Details Card
  // -----------------------------------------------------------------------
  describe('debt details card', () => {
    it('shows original amount in the creation timeline node', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      // «Дата создания» больше не отдельная строка — сумма и дата создания
      // теперь только в первом узле тайм-лайна
      expect(wrapper.text()).toContain('Долг создан');
      // totalAmount = 50000
      expect(wrapper.text()).toContain('50');
    });

    it('shows currency embedded in the amount (no separate "Валюта" row)', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      const heroAmount = wrapper.find('[data-testid="debt-hero-amount"]');
      expect(heroAmount.text()).toBe(
        formatCurrency(mockGivenDebtResponse.remainingAmount, mockGivenDebtResponse.currency),
      );
      expect(wrapper.text()).not.toContain('Валюта');
    });

    it('shows linked account name when present', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      // mockGivenDebtResponse.accountId = 'acc-1', mockAccountResponse.name = 'Основной'
      expect(wrapper.text()).toContain('Счёт');
      expect(wrapper.text()).toContain('Основной');
    });

    it('shows created date in the timeline instead of a separate "Дата создания" row', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(wrapper.text()).toContain('Долг создан');
      expect(wrapper.text()).not.toContain('Дата создания');
    });
  });

  // -----------------------------------------------------------------------
  // Debt Without Linked Account
  // -----------------------------------------------------------------------
  describe('debt without linked account', () => {
    it('hides the meta card entirely when there is nothing left to show', async () => {
      const debtWithoutAccount = {
        ...mockGivenDebtResponse,
        id: 'debt-no-acc',
        accountId: null,
      };
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([debtWithoutAccount])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage('debt-no-acc');

      // mockGivenDebtResponse has nextPaymentDate: null too, so the meta card
      // (Дата возврата + Счёт) has nothing left to render at all
      expect(wrapper.text()).not.toContain('Счёт');
      // "Основной" account name should NOT appear since accountId is null
      expect(wrapper.text()).not.toContain('Основной');
      expect(wrapper.find('[data-testid="debt-hero"]').exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Debt Without Due Date
  // -----------------------------------------------------------------------
  describe('debt without due date', () => {
    it('hides due date row when no next_payment_date', async () => {
      // mockGivenDebtResponse has nextPaymentDate: null
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      expect(wrapper.text()).not.toContain('Дата возврата');
    });
  });

  // -----------------------------------------------------------------------
  // Delete Flow
  // -----------------------------------------------------------------------
  describe('delete flow', () => {
    it('clicking delete button shows delete modal', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      expect(findInBody('[data-testid="delete-debt-btn"]')).not.toBeNull();
      await clickInBody('[data-testid="delete-debt-btn"]');

      const modal = wrapper.findComponent({ name: 'DeleteDebtModal' });
      expect(modal.exists()).toBe(true);
      expect(modal.props('modelValue')).toBe(true);
    });

    it('confirming delete sends DELETE /api/debts/:id and navigates to debts-list', async () => {
      let deletedUrl = '';
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
        http.delete('*/api/debts/:id', ({ request }) => {
          deletedUrl = request.url;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const router = createTestRouter(routes);
      router.push(`/debts/${mockGivenDebtResponse.id}`);
      await router.isReady();

      currentWrapper = renderWithProviders(DebtDetailPage, {
        router,
        provideAuth: { user: mockUser },
      });
      await flushPromises();
      await flushPromises();

      // Open the "···" sheet, then the delete modal from it
      await currentWrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="delete-debt-btn"]');

      // Confirm deletion via modal emit
      const modal = currentWrapper.findComponent({ name: 'DeleteDebtModal' });
      modal.vm.$emit('confirm');
      await flushPromises();
      await flushPromises();

      expect(deletedUrl).toContain(`/api/debts/${mockGivenDebtResponse.id}`);
      expect(router.currentRoute.value.name).toBe('debts-list');
    });

    it('closed debt bottom delete button opens modal', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockClosedDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );
      const wrapper = await renderPage(mockClosedDebtResponse.id);

      // Удаление закрытого долга — из той же шторки «···»
      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      const deleteBtn = findInBody('[data-testid="delete-debt-btn"]');
      expect(deleteBtn).not.toBeNull();
      expect(deleteBtn?.textContent).toContain('Удалить долг');

      await clickInBody('[data-testid="delete-debt-btn"]');

      const modal = wrapper.findComponent({ name: 'DeleteDebtModal' });
      expect(modal.exists()).toBe(true);
      expect(modal.props('modelValue')).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Settle: «Вернул всё», «Вернул часть», прощение и отработка
  // -----------------------------------------------------------------------
  describe('settling the debt', () => {
    beforeEach(() => {
      server.use(http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])));
    });

    it('«Вернул всё» closes the debt through close-all at once and stays on the page', async () => {
      // Список отвечает так, как ответил бы сервер после расчёта: долг уже закрыт.
      let current: MockDebtResponse = mockGivenDebtResponse;
      server.use(http.get('*/api/debts', () => HttpResponse.json([current])));
      const bodies = captureCloseAll(mockGivenDebtResponse, ([settled]) => {
        current = settled;
      });
      const strayPayments: string[] = [];
      server.use(
        http.post('*/api/debts/:id/payments', ({ params }) => {
          strayPayments.push(params.id as string);
          return HttpResponse.json({});
        }),
      );

      // Кэш правит singleton приложения — на нём и смотрим, что экран обновился.
      const wrapper = await renderPage(mockGivenDebtResponse.id, { queryClient: appQueryClient });
      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await flushPromises();

      // Без шторки и подтверждения: весь остаток на счёт долга, сумму считает сервер.
      expect(findInBody('[data-testid="settle-sheet"]')).toBeNull();
      expect(bodies).toEqual([{ debtIds: [mockGivenDebtResponse.id], accountId: 'acc-1' }]);
      expect(strayPayments).toEqual([]);

      expect(currentRouter!.currentRoute.value.name).toBe('debt-detail');
      expect(wrapper.text()).toContain('Погашен');
      expect(wrapper.find('[data-testid="settle-all-btn"]').exists()).toBe(false);

      const toast = openToast('undo');
      expect(toast?.title).toContain('Долг закрыт');
      expect(toast?.title).toContain('«Основной»');
      expect(toast?.action?.label).toBe('Отменить');
    });

    it('«Отменить» in the toast reverses the whole settlement', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      captureCloseAll(mockGivenDebtResponse);
      const reversed: string[] = [];
      server.use(
        http.post('*/api/debts/settlements/:settlementId/reverse', ({ params }) => {
          reversed.push(params.settlementId as string);
          return new HttpResponse(null, { status: 204 });
        }),
      );

      const wrapper = await renderPage(mockGivenDebtResponse.id);
      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();

      openToast('undo')!.action!.onClick();
      await flushPromises();
      await flushPromises();

      expect(reversed).toEqual(['settlement-7']);
      expect(openToast('success')?.title).toBe('Отменили');
    });

    it('a failed settlement says so and leaves the buttons in place', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.post('*/api/debts/close-all', () =>
          HttpResponse.json({ message: 'Долг уже закрыт' }, { status: 409 }),
        ),
      );

      const wrapper = await renderPage(mockGivenDebtResponse.id);
      await wrapper.find('[data-testid="settle-all-btn"]').trigger('click');
      await flushPromises();
      await flushPromises();

      expect(openToast('undo')).toBeUndefined();
      expect(openToast('error')?.title).toBe('Не удалось записать');
      expect(currentRouter!.currentRoute.value.name).toBe('debt-detail');
      const payAll = wrapper.find<HTMLButtonElement>('[data-testid="settle-all-btn"]');
      expect(payAll.exists()).toBe(true);
      expect(payAll.element.disabled).toBe(false);
    });

    it('«Вернул часть» opens the settle sheet and sends the typed amount', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const bodies = captureCloseAll(mockGivenDebtResponse);

      const wrapper = await renderPage(mockGivenDebtResponse.id);
      expect(findInBody('[data-testid="settle-sheet"]')).toBeNull();

      await wrapper.find('[data-testid="settle-part-btn"]').trigger('click');
      await flushPromises();

      expect(findInBody('[data-testid="settle-sheet"]')).not.toBeNull();
      expect(bodies).toEqual([]);

      await pressKeys('1', '0', '000');
      expect(findInBody('[data-testid="keypad-amount-display"]')?.textContent).toContain('10');
      await clickInBody('[data-testid="settle-submit"]');
      await flushPromises();

      // 10 000 из 30 000: долг остаётся открытым, шторка закрылась, экран — тот же.
      expect(bodies).toEqual([
        { debtIds: [mockGivenDebtResponse.id], accountId: 'acc-1', paymentAmount: 10000 },
      ]);
      expect(findInBody('[data-testid="settle-sheet"]')).toBeNull();
      expect(currentRouter!.currentRoute.value.name).toBe('debt-detail');
      expect(openToast('undo')?.title).toContain('Записали платёж');
    });

    it('«Простить остаток» from the actions sheet forgives through close-all with zero amount', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const bodies = captureCloseAll(mockGivenDebtResponse);

      const wrapper = await renderPage(mockGivenDebtResponse.id);
      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="forgive-debt-btn"]');
      await flushPromises();

      expect(bodies).toEqual([
        {
          debtIds: [mockGivenDebtResponse.id],
          accountId: 'acc-1',
          paymentAmount: 0,
          forgiveRemainder: true,
        },
      ]);
      expect(findInBody('[data-testid="settle-sheet"]')).toBeNull();
      expect(currentRouter!.currentRoute.value.name).toBe('debt-detail');
      expect(openToast('undo')?.title).toContain('Простили');
    });

    it('«Отработал вместо денег» opens the settle sheet in work mode', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const bodies = captureCloseAll(mockGivenDebtResponse);

      const wrapper = await renderPage(mockGivenDebtResponse.id);
      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="work-debt-btn"]');

      const sheet = findInBody('[data-testid="settle-sheet"]');
      expect(sheet).not.toBeNull();
      expect(document.body.textContent).toContain('Сколько отработал Алексей?');
      // Отработка без денег — счёта в шторке нет
      expect(findInBody('[data-testid="settle-account"]')).toBeNull();

      await pressKeys('5', '000');
      await clickInBody('[data-testid="settle-submit"]');
      await flushPromises();

      expect(bodies).toEqual([
        expect.objectContaining({
          debtIds: [mockGivenDebtResponse.id],
          paymentAmount: 5000,
          settleWithWork: true,
        }),
      ]);
    });
  });

  // -----------------------------------------------------------------------
  // Возврат в список после удаления
  // -----------------------------------------------------------------------
  describe('leaving after delete', () => {
    it('возвращает в список с тем же фильтром, из которого пришли', async () => {
      server.use(
        http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])),
        http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])),
      );

      // Фильтр списка приезжает сюда в адресе — с ним же и уезжает обратно
      const wrapper = await renderPage(mockGivenDebtResponse.id, {
        query: 'person=%D0%90%D0%BB%D0%B5%D0%BA%D1%81%D0%B5%D0%B9',
      });

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="delete-debt-btn"]');
      wrapper.findComponent({ name: 'DeleteDebtModal' }).vm.$emit('confirm');
      await flushPromises();
      await flushPromises();

      expect(currentRouter!.currentRoute.value.name).toBe('debts-list');
      expect(currentRouter!.currentRoute.value.query.person).toBe('Алексей');
    });
  });

  // -----------------------------------------------------------------------
  // Back Button
  // -----------------------------------------------------------------------
  describe('back button', () => {
    it('calls navigateBack when back button is clicked', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      const header = wrapper.findComponent({ name: 'AppHeader' });
      expect(header.exists()).toBe(true);
      header.vm.$emit('back');
      await flushPromises();

      expect(goBackOrMock).toHaveBeenCalled();
    });
  });
  // -----------------------------------------------------------------------
  // Sharing
  // -----------------------------------------------------------------------
  describe('sharing', () => {
    it('offers sharing from the actions sheet of an active debt', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      const shareBtn = findInBody('[data-testid="share-debt-btn"]');
      expect(shareBtn).not.toBeNull();
      expect((shareBtn as HTMLButtonElement).disabled).toBe(false);
    });

    it('hides sharing for a closed debt', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockClosedDebtResponse])));
      const wrapper = await renderPage(mockClosedDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      expect(findInBody('[data-testid="share-debt-btn"]')).toBeNull();
    });

    it('disables sharing for a private debt and says how to fix it', async () => {
      server.use(
        http.get('*/api/debts', () =>
          HttpResponse.json([{ ...mockGivenDebtResponse, isPrivate: true }]),
        ),
      );
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();

      const shareBtn = findInBody('[data-testid="share-debt-btn"]') as HTMLButtonElement | null;
      expect(shareBtn).not.toBeNull();
      expect(shareBtn!.disabled).toBe(true);
      expect(shareBtn!.textContent).toContain('Сначала откройте сумму');
    });

    it('opens the share drawer with a snapshot of this one debt', async () => {
      server.use(http.get('*/api/debts', () => HttpResponse.json([mockGivenDebtResponse])));
      const wrapper = await renderPage(mockGivenDebtResponse.id);

      await wrapper.find('[data-testid="debt-more-btn"]').trigger('click');
      await flushPromises();
      await clickInBody('[data-testid="share-debt-btn"]');

      const drawer = findInBody('[data-testid="share-debts-drawer"]');
      expect(drawer).not.toBeNull();
      expect(drawer!.textContent).toContain('Алексей');
      expect(drawer!.textContent).toContain('1 долг');
    });
  });
});
