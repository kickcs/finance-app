import { describe, it, expect, afterEach, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import {
  mockAnalyticsStatsResponse,
  mockAnalyticsWithDataResponse,
} from '@/test/mocks/handlers/analytics';
import { mockBudgetResponse } from '@/test/mocks/handlers/budgets';
import { formatCurrency } from '@/shared/lib/format/currency';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import AnalyticsPage from './AnalyticsPage.vue';

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

/** Шторка проверяется своим спеком; здесь важно, открыта ли она и что страница делает с её событиями. */
const SetBudgetSheetStub = defineComponent({
  name: 'SetBudgetSheet',
  props: {
    modelValue: Boolean,
    currentAmount: { type: Number, default: undefined },
    isOverride: Boolean,
    isSaving: Boolean,
    suggestedAmount: { type: Number, default: undefined },
  },
  emits: ['update:modelValue', 'save', 'reset'],
  setup: () => () => h('div', { 'data-testid': 'set-budget-sheet' }),
});

async function renderPage() {
  const router = createTestRouter([
    { path: '/analytics', component: AnalyticsPage, name: 'analytics' },
    { path: '/', component: { template: '<div />' }, name: 'home' },
  ]);
  router.push('/analytics');
  await router.isReady();

  currentWrapper = renderWithProviders(AnalyticsPage, {
    router,
    provideAuth: { user: mockUser },
    global: { stubs: { SetBudgetSheet: SetBudgetSheetStub } },
  });
  await flushPromises();
  await flushPromises();
  return currentWrapper;
}

function useCryptoAccount(
  cryptoBalances: Array<[string, number]>,
  currencies: ReturnType<typeof cryptoCurrencyResponse>[],
) {
  const account = {
    ...mockAccountResponse,
    balances: [
      balanceResponse('acc-1', 'UZS', 50_000),
      ...cryptoBalances.map(([code, amount]) => balanceResponse('acc-1', code, amount)),
    ],
  };
  server.use(
    http.get('*/api/accounts', () => HttpResponse.json([account])),
    http.get('*/api/crypto/currencies', () => HttpResponse.json(currencies)),
    http.get('*/api/transactions/stats/analytics', () =>
      HttpResponse.json({ ...mockAnalyticsWithDataResponse, isIncomplete: false }),
    ),
    http.get('*/api/transactions/stats/daily', () => HttpResponse.json([])),
    uzsRatesHandler,
  );
}

describe('AnalyticsPage — доступный баланс с криптовалютой', () => {
  afterEach(async () => {
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  it('криптовалюта входит по живому курсу к USD', async () => {
    useCryptoAccount([['CG:BITCOIN', 0.5]], [cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000)]);

    const wrapper = await renderPage();

    // 50 000 сумов + 0,5 BTC × 100 000 $ × 10 000
    const summary = wrapper.findComponent({ name: 'AnalyticsSummaryCard' });
    expect(summary.props('availableBalance')).toBe(500_050_000);
    expect(wrapper.find('[data-testid="analytics-incomplete"]').exists()).toBe(false);
  });

  it('криптовалюта без курса не входит, итог помечен неполным', async () => {
    useCryptoAccount([['CG:SOLANA', 10]], [cryptoCurrencyResponse('CG:SOLANA', 'SOL', null)]);

    const wrapper = await renderPage();

    const summary = wrapper.findComponent({ name: 'AnalyticsSummaryCard' });
    expect(summary.props('availableBalance')).toBe(50_000);
    expect(wrapper.find('[data-testid="analytics-incomplete"]').exists()).toBe(true);
  });
});

describe('AnalyticsPage — бюджет на месяц', () => {
  afterEach(async () => {
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  function useBudgetData(budget: typeof mockBudgetResponse | null) {
    server.use(
      http.get('*/api/transactions/stats/analytics', () =>
        HttpResponse.json(mockAnalyticsWithDataResponse),
      ),
      http.get('*/api/transactions/stats/daily', () => HttpResponse.json([])),
      http.get('*/api/budgets/current', () => HttpResponse.json(budget)),
    );
  }

  function budgetRowText(wrapper: ReturnType<typeof renderWithProviders>): string {
    return wrapper.get('[data-testid="summary-budget-row"]').text().replace(/\s+/g, ' ');
  }

  async function openSheet(wrapper: ReturnType<typeof renderWithProviders>) {
    await wrapper.get('[data-testid="summary-budget-row"]').trigger('click');
    await vi.dynamicImportSettled();
    await flushPromises();
    return wrapper.findComponent({ name: 'SetBudgetSheet' });
  }

  it('без бюджета предлагает его задать', async () => {
    useBudgetData(null);
    const wrapper = await renderPage();

    expect(budgetRowText(wrapper)).toBe('Бюджет на месяц Задать');
  });

  it('с бюджетом показывает полную сумму', async () => {
    useBudgetData(mockBudgetResponse);
    const wrapper = await renderPage();

    const amount = formatCurrency(1_000_000, 'UZS').replace(/\s+/g, ' ');
    expect(budgetRowText(wrapper)).toBe(`Бюджет на месяц ${amount}`);
  });

  it('сумма показана в валюте самого бюджета, а не пересчитанной', async () => {
    useBudgetData({
      ...mockBudgetResponse,
      budget: { ...mockBudgetResponse.budget, amount: 500, currency: 'USD' },
    });
    const wrapper = await renderPage();

    const amount = formatCurrency(500, 'USD').replace(/\s+/g, ' ');
    expect(budgetRowText(wrapper)).toBe(`Бюджет на месяц ${amount}`);
  });

  it('месяц без операций: строка под пустым состоянием и открывает шторку', async () => {
    server.use(
      http.get('*/api/transactions/stats/analytics', () =>
        HttpResponse.json(mockAnalyticsStatsResponse),
      ),
      http.get('*/api/transactions/stats/daily', () => HttpResponse.json([])),
      http.get('*/api/budgets/current', () => HttpResponse.json(null)),
    );
    const wrapper = await renderPage();

    expect(wrapper.findComponent({ name: 'AnalyticsSummaryCard' }).exists()).toBe(false);
    expect(wrapper.text()).toContain('Нет транзакций');
    expect(budgetRowText(wrapper)).toBe('Бюджет на месяц Задать');

    const sheet = await openSheet(wrapper);
    expect(sheet.props('modelValue')).toBe(true);
  });

  it('на прошлом месяце строки нет', async () => {
    useBudgetData(mockBudgetResponse);
    const wrapper = await renderPage();
    expect(wrapper.find('[data-testid="summary-budget-row"]').exists()).toBe(true);

    wrapper.findComponent({ name: 'PeriodBar' }).vm.$emit('prev');
    await flushPromises();
    await flushPromises();

    const summary = wrapper.findComponent({ name: 'AnalyticsSummaryCard' });
    expect(summary.props('loading')).toBe(false);
    expect(wrapper.find('[data-testid="summary-budget-row"]').exists()).toBe(false);
  });

  it('на масштабе «Год» строки нет', async () => {
    useBudgetData(mockBudgetResponse);
    const wrapper = await renderPage();
    expect(wrapper.find('[data-testid="summary-budget-row"]').exists()).toBe(true);

    wrapper.findComponent({ name: 'PeriodBar' }).vm.$emit('update:scale', 'year');
    await flushPromises();
    await flushPromises();

    expect(wrapper.find('[data-testid="summary-budget-row"]').exists()).toBe(false);
  });

  it('тап по строке открывает шторку с текущей суммой', async () => {
    useBudgetData(mockBudgetResponse);
    const wrapper = await renderPage();

    const sheet = await openSheet(wrapper);

    expect(sheet.props('modelValue')).toBe(true);
    expect(sheet.props('currentAmount')).toBe(1_000_000);
    expect(sheet.props('isOverride')).toBe(false);
  });

  it('подсказывает шторке расход прошлого месяца', async () => {
    useBudgetData(mockBudgetResponse);
    const wrapper = await renderPage();

    const sheet = await openSheet(wrapper);

    // Сравнение с прошлым периодом отвечает тем же моком, что и текущий период.
    expect(sheet.props('suggestedAmount')).toBe(mockAnalyticsWithDataResponse.totalExpense);
  });

  it.each([
    ['бюджет по умолчанию', mockBudgetResponse, '/api/budgets/default'],
    [
      'переопределение месяца',
      { ...mockBudgetResponse, budget: { ...mockBudgetResponse.budget, isDefault: false } },
      '/api/budgets/override',
    ],
  ])('сохранение: %s уходит в %s', async (_label, budget, endpoint) => {
    useBudgetData(budget);
    const saved: { path: string; body: unknown }[] = [];
    server.use(
      http.put('*/api/budgets/:kind', async ({ request }) => {
        saved.push({ path: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ budget: budget.budget });
      }),
    );
    const wrapper = await renderPage();

    const sheet = await openSheet(wrapper);
    sheet.vm.$emit('save', 2_000_000);
    await flushPromises();

    expect(saved).toHaveLength(1);
    expect(saved[0].path).toBe(endpoint);
    expect(saved[0].body).toMatchObject({ amount: 2_000_000 });
    expect(sheet.props('modelValue')).toBe(false);
  });
});

describe('AnalyticsPage — план бюджета на сегодня', () => {
  afterEach(async () => {
    currentWrapper?.unmount();
    currentWrapper = null;
    vi.useRealTimers();
    await flushPromises();
  });

  /** 13 декабря: месяц грузится по сегодняшний день, а план — от всех 31 дня. */
  async function renderOnDecember13() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    server.use(
      http.get('*/api/transactions/stats/analytics', () =>
        HttpResponse.json(mockAnalyticsWithDataResponse),
      ),
      http.get('*/api/transactions/stats/daily', () =>
        HttpResponse.json([
          { date: '2026-12-05', incomeByCurrency: {}, expenseByCurrency: { UZS: 250_000 } },
        ]),
      ),
      http.get('*/api/budgets/current', () => HttpResponse.json(mockBudgetResponse)),
    );
    return renderPage();
  }

  it('сводка и график считают план от полного финансового месяца', async () => {
    const wrapper = await renderOnDecember13();

    const summary = wrapper.findComponent({ name: 'AnalyticsSummaryCard' });
    expect(summary.props('elapsedShare')).toBeCloseTo(13 / 31, 6);

    const chart = wrapper.findComponent({ name: 'SpendingPaceChart' });
    expect(chart.props('totalDays')).toBe(31);
    expect(chart.props('todayIndex')).toBe(12);
    const entries = chart.props('entries') as { day: number; actual: number; ideal: number }[];
    expect(entries).toHaveLength(13);
    expect(entries.at(-1)!.ideal).toBeCloseTo(1_000_000 * (13 / 31), 6);
  });

  it('вердикт сводки и графика совпадает', async () => {
    const wrapper = await renderOnDecember13();

    // 250 тыс. против плана ≈419 тыс. — с запасом и там, и там.
    const fill = wrapper.get('[role="progressbar"] > div');
    expect(fill.classes()).toContain('bg-success');
    expect(wrapper.findComponent({ name: 'SpendingPaceChart' }).text()).toContain('меньше идеала');
    expect(wrapper.get('[data-testid="summary-plan-caption"]').text()).toContain(
      'план на сегодня 42%',
    );
  });
});
