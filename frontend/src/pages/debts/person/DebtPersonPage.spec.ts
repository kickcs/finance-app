import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { QueryClient } from '@tanstack/vue-query';
import { http, HttpResponse, delay } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { server } from '@/test/mocks/server';
import { makeDebt } from '@/test/fixtures/debt';
import {
  closeAllResultResponse,
  settleMockDebts,
  type CloseAllBody,
  type MockDebtResponse,
} from '@/test/mocks/handlers/debts';
import { debtQueryKeys, foldDebtsIntoPeople, type Debt } from '@/entities/debt';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { hasSharedElement } from '@/shared/lib/view-transition';
import DebtPersonPage from './DebtPersonPage.vue';

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }));
vi.mock('@/shared/lib/composables/useToast', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useToast: () => ({
    // Правка плашки — тот же вызов: спеке важен итог, а не то, сколько было шагов.
    toast: (options: object) => {
      toastSpy(options);
      return { id: 't', dismiss: vi.fn(), update: (patch: object) => toastSpy(patch) };
    },
  }),
}));

/** Шторки не открываются в этих тестах — заглушка держит их пустыми. */
const OverlayStub = {
  name: 'UOverlay',
  props: ['modelValue', 'title', 'desktop', 'maxHeight', 'fill'],
  template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>',
};

const tickets = makeDebt({
  id: 'a',
  person_name: 'Алексей',
  description: 'На билеты',
  total_amount: 1_000_000,
  remaining_amount: 1_000_000,
  account_id: 'acc-1',
  created_at: '2026-01-01T00:00:00.000Z',
});
const laptop = makeDebt({
  id: 'b',
  person_name: 'Алексей',
  description: 'Ноутбук',
  total_amount: 2_400_000,
  remaining_amount: 1_900_000,
  account_id: 'acc-1',
  created_at: '2026-02-01T00:00:00.000Z',
});
const counter = makeDebt({
  id: 'c',
  person_name: 'Алексей',
  debt_type: 'taken',
  total_amount: 200_000,
  remaining_amount: 200_000,
  created_at: '2026-03-01T00:00:00.000Z',
});

/** Ответ бэкенда для того же долга: фоновые перезапросы должны вернуть то же самое. */
function toResponse(d: Debt): MockDebtResponse {
  return {
    id: d.id,
    userId: d.user_id,
    name: d.name,
    totalAmount: d.total_amount,
    remainingAmount: d.remaining_amount,
    monthlyPayment: null,
    nextPaymentDate: d.next_payment_date,
    createdAt: d.created_at,
    debtType: d.debt_type,
    personName: d.person_name ?? '',
    accountId: d.account_id ?? '',
    transactionId: d.transaction_id,
    closeTransactionId: null,
    isClosed: d.is_closed,
    currency: d.currency,
    sourceTransactionId: null,
    description: d.description,
    closedAt: null,
    forgivenAmount: d.forgiven_amount ?? 0,
    isPrivate: d.is_private,
    feeAmount: 0,
  };
}

const routes = [
  { path: '/debts', name: 'debts-list', component: { template: '<div />' } },
  { path: '/debts/person/:person', name: 'debt-person', component: DebtPersonPage },
  { path: '/debts/:id', name: 'debt-detail', component: { template: '<div />' } },
  { path: '/transactions/new', name: 'new-transaction', component: { template: '<div />' } },
];

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function render({
  cached = [tickets, laptop, counter] as Debt[] | null,
  person = 'Алексей',
} = {}) {
  // Кэш живёт, пока тест не кончится: иначе gcTime 0 снёс бы его до монтирования.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  if (cached) queryClient.setQueryData(debtQueryKeys.list(mockUser.id, 'active'), cached);

  const router = createTestRouter(routes);
  await router.push({
    name: 'debt-person',
    params: { person },
    query: { direction: 'given' },
  });
  wrapper = renderWithProviders(DebtPersonPage, {
    router,
    queryClient,
    provideAuth: { user: mockUser },
    attachTo: document.body,
    global: {
      stubs: {
        UOverlay: OverlayStub,
        AppHeader: { template: '<div><slot name="actions" /></div>' },
      },
    },
  });
  return { wrapper, router };
}

/** Открытые и закрытые долги приходят разными запросами — по `status` в адресе. */
function byStatus<T>(request: Request, active: T[], closed: T[]): T[] {
  return new URL(request.url).searchParams.get('status') === 'closed' ? closed : active;
}

const text = (testId: string) =>
  wrapper!.get(`[data-testid="${testId}"]`).text().replace(/\s+/g, ' ').trim();

beforeEach(() => {
  toastSpy.mockClear();
  setIsDesktopForTests(false);
  server.use(
    http.get('*/api/debts', ({ request }) =>
      HttpResponse.json(byStatus(request, [tickets, laptop, counter].map(toResponse), [])),
    ),
  );
});

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  setIsDesktopForTests(null);
  await flushPromises();
});

describe('DebtPersonPage', () => {
  it('первый заход рисуется из кэша главной, без заглушки, и цель морфа уже на месте', async () => {
    await render();

    expect(wrapper!.find('[data-testid="person-note-loading"]').exists()).toBe(false);
    expect(text('person-note-headline')).toBe('Алексей должен вам');
    expect(text('person-note-amount')).toBe('2 900 000 UZS');
    // Тот же id, что у суммы на кольце главной (`person-${personName}_${debtType}`)
    expect(hasSharedElement('person-Алексей_given')).toBe(true);
  });

  it('без кэша — короткая заглушка, а не «не найден»', async () => {
    server.use(
      http.get('*/api/debts', async () => {
        await delay(50);
        return HttpResponse.json([tickets, laptop].map(toResponse));
      }),
    );
    await render({ cached: null });
    expect(wrapper!.find('[data-testid="person-note-loading"]').exists()).toBe(true);
    expect(wrapper!.find('[data-testid="not-found"]').exists()).toBe(false);

    await delay(80);
    await flushPromises();
    expect(text('person-note-amount')).toBe('2 900 000 UZS');
  });

  it('человек без долгов — «не найден»', async () => {
    server.use(http.get('*/api/debts', () => HttpResponse.json([])));
    await render({ cached: [] });
    await flushPromises();
    expect(wrapper!.find('[data-testid="not-found"]').exists()).toBe(true);
  });

  it('долги — старые первыми, у частично погашенного «из …»; полоса «Вернул X из Y»', async () => {
    await render();
    const rows = wrapper!.findAll('[data-testid^="person-debt-"]');
    expect(rows.map((r) => r.attributes('data-testid'))).toEqual([
      'person-debt-a',
      'person-debt-b',
    ]);
    expect(rows[1].text().replace(/\s+/g, ' ')).toContain('из 2 400 000');
    expect(rows[0].text()).not.toContain('из ');
    expect(text('debt-meter')).toContain('Вернул 500 000 из 3 400 000');
  });

  it('имя в другом регистре — тот же человек: сумма равна строке списка', async () => {
    const debts = [
      makeDebt({ id: 'i1', person_name: 'Иван', remaining_amount: 300_000 }),
      makeDebt({ id: 'i2', person_name: ' иван ', remaining_amount: 200_000 }),
      makeDebt({ id: 'p1', person_name: 'Пётр', remaining_amount: 70_000 }),
      makeDebt({ id: 'i3', person_name: 'ИВАН', is_closed: true, remaining_amount: 0 }),
    ];
    const [open, settled] = [debts.slice(0, 3), debts.slice(3)];
    server.use(
      http.get('*/api/debts', ({ request }) =>
        HttpResponse.json(byStatus(request, open.map(toResponse), settled.map(toResponse))),
      ),
    );
    await render({ cached: open, person: 'иван' });
    await flushPromises();

    const row = foldDebtsIntoPeople(open, (amount) => amount).find((p) => p.key === 'иван')!;
    expect(row.net).toBe(500_000);
    expect(text('person-note-amount')).toBe('500 000 UZS');
  });

  it('встречный долг — строкой с «Зачесть»', async () => {
    await render();
    expect(text('person-note-counter')).toContain('Вы тоже должны ему 200 000');
    expect(wrapper!.find('[data-testid="person-note-offset"]').exists()).toBe(true);
  });

  it('Зачёт берёт долги под любым написанием имени — столько же, сколько сервер', async () => {
    let body: unknown = null;
    server.use(
      http.post('*/api/debts/offset', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ personName: '', currency: 'UZS', offsetAmount: 0, debts: [] });
      }),
    );
    const upper = { ...tickets, person_name: 'АЛЕКСЕЙ ', remaining_amount: 100_000 };
    const lower = { ...counter, id: 'd', person_name: ' алексей', remaining_amount: 300_000 };
    await render({ cached: [upper, laptop, counter, lower] });

    expect(text('person-note-counter')).toContain('Вы тоже должны ему 500 000');
    await wrapper!.get('[data-testid="person-note-offset"]').trigger('click');
    await flushPromises();
    const dialog = wrapper!.findComponent({ name: 'OffsetDebtsModal' });
    expect(dialog.props('position')).toEqual({
      currency: 'UZS',
      given: 2_000_000,
      taken: 500_000,
      offsetAmount: 500_000,
    });
    dialog.vm.$emit('confirm');
    await flushPromises();
    expect(body).toMatchObject({ personName: 'Алексей', currency: 'UZS' });
  });

  it('«Вернул всё» сразу закрывает все долги стороны, «Отменить» в тосте снимает расчёт', async () => {
    let closeBody: CloseAllBody | null = null;
    let reversed: string | null = null;
    server.use(
      http.post('*/api/debts/close-all', async ({ request }) => {
        closeBody = (await request.json()) as CloseAllBody;
        return HttpResponse.json(
          closeAllResultResponse({
            settlementId: 'settle-42',
            debts: settleMockDebts([tickets, laptop].map(toResponse), closeBody),
          }),
        );
      }),
      http.post('*/api/debts/settlements/:id/reverse', ({ params }) => {
        reversed = params.id as string;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await render();
    await flushPromises();

    expect(text('settle-all-btn')).toBe('Вернул всё');
    await wrapper!.get('[data-testid="settle-all-btn"]').trigger('click');
    await flushPromises();

    expect(closeBody).toMatchObject({ debtIds: ['a', 'b'], accountId: 'acc-1' });
    expect(closeBody!.paymentAmount).toBeUndefined();

    const undoToast = toastSpy.mock.calls
      .map(([arg]) => arg)
      .find((arg) => arg.action?.label === 'Отменить');
    expect(undoToast.title).toBe('Долги закрыты');
    expect(undoToast.description.replace(/\s/g, ' ')).toBe('2 900 000 на «Основной»');

    await undoToast.action.onClick();
    await flushPromises();
    expect(reversed).toBe('settle-42');
  });

  it('всё закрыто — «больше ничего не должен» и одна кнопка «Дать ещё»', async () => {
    const closedTickets = { ...tickets, is_closed: true, remaining_amount: 0 };
    server.use(
      http.get('*/api/debts', ({ request }) =>
        HttpResponse.json(byStatus(request, [], [toResponse(closedTickets)])),
      ),
    );
    const { router } = await render({ cached: [] });
    await flushPromises();

    expect(text('person-note-headline')).toBe('Алексей больше ничего не должен');
    expect(wrapper!.find('[data-testid="settle-all-btn"]').exists()).toBe(false);
    await wrapper!.get('[data-testid="person-note-add"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('new-transaction');
    expect(router.currentRoute.value.query).toMatchObject({
      type: 'debt',
      person: 'Алексей',
      debtType: 'given',
    });
  });

  it('закрытые приватные долги держат маску и в «больше ничего не должен»', async () => {
    const closedSecret = { ...tickets, is_closed: true, remaining_amount: 0, is_private: true };
    server.use(
      http.get('*/api/debts', ({ request }) =>
        HttpResponse.json(byStatus(request, [], [toResponse(closedSecret)])),
      ),
    );
    await render({ cached: [] });
    await flushPromises();

    expect(text('person-note-headline')).toBe('••• больше ничего не должен');
  });

  it('история пишет «Платёж» и «Отработка», а не описание записи с настоящим именем', async () => {
    const row = (over: Record<string, unknown>) => ({
      ...mockTransactionResponse,
      debtId: 'a',
      type: 'income',
      isInformational: false,
      ...over,
    });
    server.use(
      http.get('*/api/transactions', ({ request }) => {
        const debtId = new URL(request.url).searchParams.get('debtId');
        const data =
          debtId === 'a'
            ? [
                row({
                  id: 'p1',
                  categoryId: 'debt_return_to_me',
                  description: 'Возврат долга: Алексей',
                }),
                row({
                  id: 'w1',
                  categoryId: 'debt_worked_off',
                  isInformational: true,
                  description: 'Отработка долга: Алексей — ремонт',
                }),
              ]
            : [];
        return HttpResponse.json({ data, nextCursor: null, hasMore: false });
      }),
    );
    await render();
    await flushPromises();

    await wrapper!.get('[data-testid="person-note-history-btn"]').trigger('click');
    await flushPromises();

    const rows = wrapper!.findAll('[data-testid="person-note-history-row"]').map((r) => r.text());
    expect(rows.some((t) => t.startsWith('Платёж'))).toBe(true);
    expect(rows.some((t) => t.startsWith('Отработка'))).toBe(true);
    expect(rows.join(' ')).not.toContain('Отработка долга');
    expect(rows.join(' ')).not.toContain('Алексей');
  });

  it('отказ сервера на запись части возвращает шторку с набранной суммой, повтор — только по нажатию', async () => {
    let calls = 0;
    server.use(
      http.post('*/api/debts/close-all', () => {
        calls += 1;
        return HttpResponse.json({ message: 'Счёт не найден' }, { status: 400 });
      }),
    );
    await render();
    await flushPromises();

    await wrapper!.get('[data-testid="settle-part-btn"]').trigger('click');
    await flushPromises();
    for (const key of ['4', '0', '000']) {
      await wrapper!.get(`[data-testid="keypad-key-${key}"]`).trigger('click');
    }
    await wrapper!.get('[data-testid="settle-submit"]').trigger('click');
    await flushPromises();
    await flushPromises();

    expect(calls).toBe(1);
    expect(wrapper!.find('[data-testid="settle-sheet"]').exists()).toBe(true);
    expect(text('keypad-amount-display').replace(/\s/g, '')).toBe('40000');
  });

  it('без ответа сервера черновик не держим: платёж мог записаться', async () => {
    server.use(http.post('*/api/debts/close-all', () => HttpResponse.error()));
    await render();
    await flushPromises();

    await wrapper!.get('[data-testid="settle-part-btn"]').trigger('click');
    await flushPromises();
    for (const key of ['4', '0', '000']) {
      await wrapper!.get(`[data-testid="keypad-key-${key}"]`).trigger('click');
    }
    await wrapper!.get('[data-testid="settle-submit"]').trigger('click');
    await flushPromises();
    await flushPromises();

    expect(wrapper!.find('[data-testid="settle-sheet"]').exists()).toBe(false);
    await wrapper!.get('[data-testid="settle-part-btn"]').trigger('click');
    await flushPromises();
    expect(text('keypad-amount-display').replace(/\s/g, '')).toBe('0');
  });

  describe('ответ на запись потерян, долги на экране прежние', () => {
    function serveLedger() {
      const ledger = createDebtLedger();
      for (const debt of [tickets, laptop, counter]) ledger.debts.set(debt.id, toResponse(debt));
      server.use(...ledger.handlers);
      ledger.dropNext('after');
      return ledger;
    }

    async function payPart(...keys: string[]) {
      await wrapper!.get('[data-testid="settle-part-btn"]').trigger('click');
      await flushPromises();
      for (const key of keys) {
        await wrapper!.get(`[data-testid="keypad-key-${key}"]`).trigger('click');
      }
      await wrapper!.get('[data-testid="settle-submit"]').trigger('click');
    }

    const alreadyRecorded = expect.objectContaining({ title: 'Уже записано' });

    it('повтор платежа не пишет второй, записанный можно отменить', async () => {
      const ledger = serveLedger();
      await render();
      await flushPromises();
      await payPart('4', '0', '000');
      await vi.waitFor(() =>
        expect(toastSpy).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Не удалось записать' }),
        ),
      );
      await payPart('4', '0', '000');

      await vi.waitFor(() => expect(toastSpy).toHaveBeenLastCalledWith(alreadyRecorded));
      expect(ledger.settlements.size).toBe(1);
      expect(toastSpy.mock.lastCall![0].action.label).toBe('Отменить');
    });

    it('после «Уже записано» следующий платёж — новый', async () => {
      const ledger = serveLedger();
      await render();
      await flushPromises();
      for (const count of [1, 2, 3]) {
        await payPart('4', '0', '000');
        await vi.waitFor(() => expect(ledger.bodies.settle).toHaveLength(count));
        await vi.waitFor(() =>
          expect(toastSpy).not.toHaveBeenLastCalledWith(
            expect.objectContaining({ variant: 'pending' }),
          ),
        );
      }
      expect(ledger.settlements.size).toBe(2);
    });

    it('повтор Зачёта не проводит второй', async () => {
      const ledger = serveLedger();
      await render();
      await wrapper!.get('[data-testid="person-note-offset"]').trigger('click');
      const dialog = wrapper!.findComponent({ name: 'OffsetDebtsModal' });
      dialog.vm.$emit('confirm');
      await vi.waitFor(() =>
        expect(toastSpy).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Не удалось зачесть долги' }),
        ),
      );
      dialog.vm.$emit('confirm');

      await vi.waitFor(() => expect(toastSpy).toHaveBeenLastCalledWith(alreadyRecorded));
      expect(ledger.settlements.size).toBe(1);
    });
  });

  it('тап по долгу открывает его экран', async () => {
    const { router } = await render();
    await wrapper!.get('[data-testid="person-debt-b"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('debt-detail');
    expect(router.currentRoute.value.params.id).toBe('b');
  });
});
