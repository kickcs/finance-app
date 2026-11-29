import { describe, it, expect, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockAnalyticsWithDataResponse } from '@/test/mocks/handlers/analytics';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import AnalyticsPage from './AnalyticsPage.vue';

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage() {
  const router = createTestRouter([
    { path: '/analytics', component: AnalyticsPage, name: 'analytics' },
    { path: '/', component: { template: '<div />' }, name: 'home' },
  ]);
  router.push('/analytics');
  await router.isReady();

  currentWrapper = renderWithProviders(AnalyticsPage, { router, provideAuth: { user: mockUser } });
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
