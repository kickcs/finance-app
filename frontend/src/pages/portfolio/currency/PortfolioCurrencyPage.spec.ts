import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { portfolioFixture } from '@/test/fixtures/portfolio';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import PortfolioCurrencyPage from './PortfolioCurrencyPage.vue';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

async function openCurrency(id: string) {
  server.use(http.get('*/api/crypto/portfolio', () => HttpResponse.json(portfolioFixture)));
  const stub = { template: '<div />' };
  const router = createTestRouter([
    { path: '/portfolio', name: ROUTE_NAMES.PORTFOLIO, component: stub },
    { path: '/portfolio/:id', name: ROUTE_NAMES.PORTFOLIO_CURRENCY, component: stub },
    { path: '/accounts/:id', name: ROUTE_NAMES.ACCOUNT_DETAIL, component: stub },
  ]);
  router.push(`/portfolio/${id}`);
  await router.isReady();
  wrapper = renderWithProviders(PortfolioCurrencyPage, { router, provideAuth: { user: mockUser } });
  await vi.waitFor(() =>
    expect(wrapper!.find('[data-testid="currency-summary"]').exists()).toBe(true),
  );
  return wrapper;
}

const textOf = (w: NonNullable<typeof wrapper>, selector: string) =>
  w
    .find(selector)
    .text()
    .replace(/\u00a0/g, ' ');

const operation = (id: string, currency: string, description: string) => ({
  ...mockTransactionResponse,
  id,
  currency,
  amount: 0.001,
  netAmount: 0.001,
  description,
});

describe('экран валюты', () => {
  it('у проданной целиком валюты — реализованная прибыль, без линейки и разбивки', async () => {
    const w = await openCurrency('solana');

    expect(textOf(w, '[data-testid="currency-realized"]')).toContain('+$50.00');
    expect(textOf(w, '[data-testid="currency-summary"]')).toContain('Продано полностью');
    expect(w.find('[data-testid="price-ruler"]').exists()).toBe(false);
    expect(w.find('[data-testid="holdings"]').exists()).toBe(false);
    // Менять нечего.
    expect(w.find('[data-testid="currency-exchange"]').exists()).toBe(false);
  });

  it('у монеты с остатком есть «Обменять» — шторка открывается с этой монеты', async () => {
    const w = await openCurrency('tether');

    const button = w.find('[data-testid="currency-exchange"]');
    expect(button.text()).toBe('Обменять USDT');
    await button.trigger('click');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Обменять'));
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-testid="conversion-submit"]')).not.toBeNull(),
    );
  });

  it('история — только операции этой валюты', async () => {
    const requested: (string | null)[] = [];
    server.use(
      http.get('*/api/transactions', ({ request }) => {
        const currency = new URL(request.url).searchParams.get('currency');
        requested.push(currency);
        const data =
          currency === 'CG:BITCOIN'
            ? [operation('tx-btc', 'CG:BITCOIN', 'Покупка биткоина')]
            : [operation('tx-uzs', 'UZS', 'Продукты')];
        return HttpResponse.json({ data, nextCursor: null, hasMore: false });
      }),
    );
    const w = await openCurrency('bitcoin');

    await vi.waitFor(() => expect(w.findAll('[data-testid="currency-operation"]')).toHaveLength(1));
    expect(requested).toEqual(['CG:BITCOIN']);
    const operations = textOf(w, '[data-testid="currency-operations"]');
    expect(operations).toContain('Покупка биткоина');
    expect(operations).not.toContain('Продукты');
  });

  it('в минусе линейка говорит, сколько цене нужно до прибыли', async () => {
    const w = await openCurrency('ethereum');

    await vi.waitFor(() => expect(w.find('[data-testid="price-ruler"]').exists()).toBe(true));
    const ruler = textOf(w, '[data-testid="price-ruler"]');
    expect(ruler).toContain('Средняя $2,400.00');
    expect(ruler).toContain('Сейчас $2,000.00');
    expect(ruler).toContain('До прибыли цене нужно вырасти на 20,0%');
  });

  it('у стейблкоина нет линейки цены и реализованной прибыли', async () => {
    const w = await openCurrency('tether');

    expect(textOf(w, '[data-testid="currency-summary"]')).toContain('Считается долларом');
    expect(w.find('[data-testid="price-ruler"]').exists()).toBe(false);
    expect(w.find('[data-testid="currency-realized"]').exists()).toBe(false);
    expect(w.findAll('[data-testid="holding-row"]')).toHaveLength(1);
  });

  it('валюты нет в портфеле — экран так и говорит', async () => {
    server.use(http.get('*/api/crypto/portfolio', () => HttpResponse.json(portfolioFixture)));
    const stub = { template: '<div />' };
    const router = createTestRouter([
      { path: '/portfolio', name: ROUTE_NAMES.PORTFOLIO, component: stub },
      { path: '/portfolio/:id', name: ROUTE_NAMES.PORTFOLIO_CURRENCY, component: stub },
    ]);
    router.push('/portfolio/dogecoin');
    await router.isReady();
    wrapper = renderWithProviders(PortfolioCurrencyPage, {
      router,
      provideAuth: { user: mockUser },
    });

    await vi.waitFor(() =>
      expect(wrapper!.find('[data-testid="currency-not-found"]').exists()).toBe(true),
    );
  });
});
