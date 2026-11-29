import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { RouterView } from 'vue-router';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { server } from '@/test/mocks/server';
import { emptyPortfolioResponse } from '@/test/mocks/handlers/crypto';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { portfolioFixture, positionFixture } from '@/test/fixtures/portfolio';
import PortfolioPage from './PortfolioPage.vue';
import PortfolioCurrencyPage from './currency/PortfolioCurrencyPage.vue';

vi.mock('@/app/router', () => ({
  goBackOr: vi.fn(),
  transitionName: { value: 'fade' },
  resetOnboardingVerified: vi.fn(),
}));

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

function servePortfolio(body: JsonBodyType) {
  server.use(http.get('*/api/crypto/portfolio', () => HttpResponse.json(body)));
}

const stub = { template: '<div />' };

async function renderPage(readyTestId = 'portfolio-summary') {
  const router = createTestRouter([
    { path: '/', component: stub },
    { path: '/portfolio/:id', name: ROUTE_NAMES.PORTFOLIO_CURRENCY, component: stub },
  ]);
  wrapper = renderWithProviders(PortfolioPage, { router, provideAuth: { user: mockUser } });
  await vi.waitFor(() =>
    expect(wrapper!.find(`[data-testid="${readyTestId}"]`).exists()).toBe(true),
  );
  return wrapper;
}

/** Содержимое шторки уезжает в портал на body — ищем по документу. */
async function inSheet<T extends Element = HTMLElement>(selector: string): Promise<T> {
  let found: T | null = null;
  await vi.waitFor(() => {
    found = document.body.querySelector<T>(selector);
    expect(found).not.toBeNull();
  });
  return found!;
}

function typeInto(field: Element, value: string) {
  const input = field.matches('input')
    ? (field as HTMLInputElement)
    : field.querySelector('input')!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

const bitcoinCoin = {
  id: 'bitcoin',
  code: 'CG:BITCOIN',
  symbol: 'BTC',
  name: 'Bitcoin',
  iconUrl: '/crypto/icons/bitcoin',
};

/** Сервер, на котором начальная позиция действительно попадает в портфель. */
function serveOpeningPositionFlow() {
  const requests: Record<string, unknown>[] = [];
  let portfolio: JsonBodyType = emptyPortfolioResponse;
  server.use(
    http.get('*/api/crypto/portfolio', () => HttpResponse.json(portfolio)),
    http.get('*/api/crypto/catalog/search', () => HttpResponse.json([bitcoinCoin])),
    http.post('*/api/crypto/currencies', () =>
      HttpResponse.json({
        ...bitcoinCoin,
        isStablecoin: false,
        usdRate: 100000,
        usdChange24h: 1,
        rateUpdatedAt: '2026-11-29T09:05:00.000Z',
      }),
    ),
    http.post('*/api/transactions/opening-position', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      requests.push(body);
      const amount = body.amount as number;
      const usdValue = (body.usdValue as number | undefined) ?? amount * 100000;
      portfolio = {
        ...emptyPortfolioResponse,
        totalUsdValue: amount * 100000,
        totalValue: amount * 100000 * 12800,
        positions: [
          positionFixture({
            quantity: amount,
            accounts: [{ accountId: 'acc-1', accountName: 'Основной', quantity: amount }],
            averageUsdPrice: usdValue / amount,
            usdValue: amount * 100000,
            usdCost: usdValue,
            unrealizedUsdProfit: amount * 100000 - usdValue,
            unrealizedProfitPercent: ((amount * 100000 - usdValue) / usdValue) * 100,
            share: 1,
          }),
        ],
      };
      return HttpResponse.json({
        ...mockTransactionResponse,
        type: 'adjustment',
        categoryId: 'opening_position',
        amount,
        currency: body.currency,
      });
    }),
  );
  return requests;
}

/** Заполняет форму начальной позиции: криптовалюта поиском по каталогу и количество. */
async function fillOpeningPosition(quantity: string, paidUsd?: string) {
  typeInto(await inSheet('[data-testid="opening-position-search"]'), 'bitc');
  (await inSheet<HTMLButtonElement>('[data-testid="pick-crypto-bitcoin"]')).click();
  await inSheet('[data-testid="opening-position-coin"]');
  typeInto(await inSheet('[data-testid="opening-position-amount"]'), quantity);
  if (paidUsd) typeInto(await inSheet('[data-testid="opening-position-usd"]'), paidUsd);
  await flushPromises();
}

/** Текст без неразрывных пробелов: разряды сумм иначе не сверить литералом. */
const textOf = (el: { text(): string }) => el.text().replace(/\u00a0/g, ' ');

describe('Портфель', () => {
  it('строит строки валют из ответа API', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const btc = page.find('[data-testid="portfolio-row-bitcoin"]');
    expect(textOf(btc)).toContain('BTC');
    expect(textOf(btc)).toContain('50%');
    expect(textOf(btc)).toContain('0,0123');
    expect(btc.find('[data-testid="trailing-zeros"]').text()).toBe('0000');
    expect(textOf(btc)).toContain('$1,230.00');
    expect(textOf(btc)).toContain('$100,000.00');
    expect(textOf(btc)).toContain('2,5%');
    expect(textOf(btc)).toContain('$80,000.00');
    expect(textOf(btc.find('[data-testid="profit-badge"]'))).toContain('+$246.00');
    expect(textOf(btc.find('[data-testid="profit-badge"]'))).toContain('+25,0%');

    const eth = page.find('[data-testid="portfolio-row-ethereum"]');
    expect(eth.find('[data-testid="profit-badge"]').classes()).toContain('text-danger');
    expect(textOf(eth.find('[data-testid="profit-badge"]'))).toContain('-$200.00');
  });

  it('у стейблкоина вместо прибыли подпись, что он считается долларом', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const usdt = page.find('[data-testid="portfolio-row-tether"]');
    expect(usdt.text()).toContain('Считается долларом');
    expect(usdt.find('[data-testid="profit-badge"]').exists()).toBe(false);
  });

  it('у валюты без курса нет ни стоимости, ни прибыли', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const pepe = page.find('[data-testid="portfolio-row-pepe"]');
    expect(pepe.text()).toContain('Нет курса');
    expect(pepe.find('[data-testid="profit-badge"]').exists()).toBe(false);
  });

  it('кольцо долей строится из стоимости позиций в фирменных цветах', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const strokes = page
      .findAll('[data-testid="portfolio-ring"] path')
      .map((path) => path.attributes('stroke'));
    // PEPE без курса и полностью проданный SOL в кольцо не попадают.
    expect(strokes).toEqual(['#F7931A', '#627EEA', '#26A17B']);
  });

  it('валюта без фирменного цвета получает цвет из палитры', async () => {
    servePortfolio({
      ...portfolioFixture,
      isIncomplete: false,
      positions: [
        positionFixture({ id: 'bitcoin', share: 0.7, usdValue: 700 }),
        positionFixture({
          id: 'dogecoin',
          code: 'CG:DOGECOIN',
          symbol: 'DOGE',
          name: 'Dogecoin',
          share: 0.3,
          usdValue: 300,
        }),
      ],
    });
    const page = await renderPage();

    const strokes = page
      .findAll('[data-testid="portfolio-ring"] path')
      .map((path) => path.attributes('stroke'));
    expect(strokes).toHaveLength(2);
    expect(strokes[0]).toBe('#F7931A');
    expect(strokes[1]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(strokes[1]).not.toBe('#F7931A');
  });

  it('в центре кольца итог в основной валюте, под ним в USD', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const center = textOf(page.find('[data-testid="portfolio-ring-center"]'));
    expect(center).toMatch(/31,49 млн/);
    expect(center).toContain('$2,460.00');
  });

  it('общая нереализованная прибыль в USD и процентах без стейблкоинов', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const summary = textOf(page.find('[data-testid="portfolio-profit"]'));
    expect(summary).toContain('+$46.00');
    expect(summary).toContain('+2,1%');
    expect(summary).toContain('без стейблкоинов');
  });

  it('неполный итог помечен и называет валюты без курса', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    const note = textOf(page.find('[data-testid="portfolio-rate-note"]'));
    expect(note).toContain('Итог неполный');
    expect(note).toContain('PEPE');
  });

  it('полный итог не помечен, но время курса видно', async () => {
    servePortfolio({
      ...portfolioFixture,
      isIncomplete: false,
      positions: portfolioFixture.positions.filter((p) => p.id !== 'pepe'),
    });
    const page = await renderPage();

    const note = textOf(page.find('[data-testid="portfolio-rate-note"]'));
    expect(note).not.toContain('Итог неполный');
    expect(note).toMatch(/По курсу на/);
  });

  it('полностью проданная валюта видна отдельно с реализованной прибылью', async () => {
    servePortfolio(portfolioFixture);
    const page = await renderPage();

    expect(page.find('[data-testid="portfolio-row-solana"]').exists()).toBe(false);
    const closed = page.find('[data-testid="portfolio-closed-solana"]');
    expect(textOf(closed)).toContain('SOL');
    expect(textOf(closed)).toContain('+$50.00');
  });

  it('пустой портфель ведёт к форме начальной позиции', async () => {
    const page = await renderPage('portfolio-empty');

    const action = page
      .find('[data-testid="portfolio-empty"]')
      .findAll('button')
      .find((b) => b.text().includes('Добавить позицию'))!;
    await action.trigger('click');

    await inSheet('[data-testid="opening-position-form"]');
    expect(document.body.textContent).toContain('Начальная позиция');
  });

  it('форма отправляет начальную позицию, и она сразу видна в портфеле со средней ценой', async () => {
    const requests = serveOpeningPositionFlow();
    const page = await renderPage('portfolio-empty');
    await page.find('[data-testid="portfolio-add"]').trigger('click');

    await fillOpeningPosition('0.5', '30000');
    (await inSheet<HTMLButtonElement>('[data-testid="opening-position-submit"]')).click();

    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({
      accountId: 'acc-1',
      currency: 'CG:BITCOIN',
      amount: 0.5,
      usdValue: 30000,
    });
    expect(new Date(requests[0].date as string).toString()).not.toBe('Invalid Date');

    await vi.waitFor(() =>
      expect(page.find('[data-testid="portfolio-row-bitcoin"]').exists()).toBe(true),
    );
    expect(textOf(page.find('[data-testid="portfolio-row-bitcoin"]'))).toContain(
      'средняя $60,000.00',
    );
  });

  it('без уплаченной суммы позиция уходит без стоимости — сервер оценит её по курсу', async () => {
    const requests = serveOpeningPositionFlow();
    const page = await renderPage('portfolio-empty');
    await page.find('[data-testid="portfolio-add"]').trigger('click');

    await fillOpeningPosition('0.25');
    (await inSheet<HTMLButtonElement>('[data-testid="opening-position-submit"]')).click();

    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).not.toHaveProperty('usdValue');
    expect(requests[0]).toMatchObject({ currency: 'CG:BITCOIN', amount: 0.25 });
  });

  it('без количества форму не отправить', async () => {
    serveOpeningPositionFlow();
    const page = await renderPage('portfolio-empty');
    await page.find('[data-testid="portfolio-add"]').trigger('click');

    typeInto(await inSheet('[data-testid="opening-position-search"]'), 'bitc');
    (await inSheet<HTMLButtonElement>('[data-testid="pick-crypto-bitcoin"]')).click();
    await inSheet('[data-testid="opening-position-coin"]');

    const submit = await inSheet<HTMLButtonElement>('[data-testid="opening-position-submit"]');
    expect(submit.disabled).toBe(true);
  });

  describe('экран валюты', () => {
    /** Настоящие страницы за RouterView: тап по строке проходит через навигацию. */
    async function renderApp() {
      const router = createTestRouter([
        { path: '/portfolio', name: ROUTE_NAMES.PORTFOLIO, component: PortfolioPage },
        {
          path: '/portfolio/:id',
          name: ROUTE_NAMES.PORTFOLIO_CURRENCY,
          component: PortfolioCurrencyPage,
        },
        { path: '/accounts/:id', name: ROUTE_NAMES.ACCOUNT_DETAIL, component: stub },
      ]);
      router.push('/portfolio');
      await router.isReady();
      wrapper = renderWithProviders(RouterView, { router, provideAuth: { user: mockUser } });
      await vi.waitFor(() =>
        expect(wrapper!.find('[data-testid="portfolio-row-bitcoin"]').exists()).toBe(true),
      );
      return { page: wrapper, router };
    }

    it('тап по строке открывает экран валюты с линейкой цены и разбивкой по местам', async () => {
      servePortfolio({
        ...portfolioFixture,
        positions: [
          positionFixture({
            quantity: 0.0123,
            accounts: [
              { accountId: 'acc-1', accountName: 'Binance', quantity: 0.01 },
              { accountId: 'acc-2', accountName: 'Холодный кошелёк', quantity: 0.0023 },
            ],
          }),
          ...portfolioFixture.positions.slice(1),
        ],
      });
      const { page, router } = await renderApp();

      await page.find('[data-testid="portfolio-row-bitcoin"]').trigger('click');

      await vi.waitFor(() => expect(page.find('[data-testid="price-ruler"]').exists()).toBe(true));
      expect(router.currentRoute.value.params.id).toBe('bitcoin');

      const ruler = textOf(page.find('[data-testid="price-ruler"]'));
      expect(ruler).toContain('Средняя $80,000.00');
      expect(ruler).toContain('Сейчас $100,000.00');
      expect(ruler).toContain('выше средней на 25,0%');

      const places = page.findAll('[data-testid="holding-row"]').map(textOf);
      expect(places).toHaveLength(2);
      expect(places[0]).toContain('Binance');
      expect(places[0]).toContain('0,01');
      expect(places[0]).toContain('81%');
      expect(places[1]).toContain('Холодный кошелёк');
      expect(places[1]).toContain('0,0023');
      expect(places[1]).toContain('19%');
    });

    it('строка проданной целиком валюты тоже открывает её экран', async () => {
      servePortfolio(portfolioFixture);
      const { page, router } = await renderApp();

      await page.find('[data-testid="portfolio-closed-solana"]').trigger('click');

      await vi.waitFor(() => expect(router.currentRoute.value.params.id).toBe('solana'));
      await vi.waitFor(() =>
        expect(page.find('[data-testid="currency-realized"]').exists()).toBe(true),
      );
    });
  });

  describe('график стоимости', () => {
    const points = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        date: `2026-11-${String(10 + i).padStart(2, '0')}`,
        usdValue: 2000 + i * 100,
      }));

    function serveHistory(body: JsonBodyType) {
      server.use(http.get('*/api/crypto/portfolio/history', () => HttpResponse.json(body)));
    }

    it('пока снимков меньше семи — обещание, через сколько дней появится график', async () => {
      servePortfolio(portfolioFixture);
      serveHistory(points(3));
      const page = await renderPage();

      await vi.waitFor(() =>
        expect(page.find('[data-testid="portfolio-chart-placeholder"]').exists()).toBe(true),
      );
      expect(textOf(page.find('[data-testid="portfolio-chart-placeholder"]'))).toContain(
        'График появится через 4 дня',
      );
      expect(page.find('[data-testid="portfolio-value-chart"]').exists()).toBe(false);
    });

    it('с семью снимками под списком — график стоимости', async () => {
      servePortfolio(portfolioFixture);
      serveHistory(points(7));
      const page = await renderPage();

      await vi.waitFor(() =>
        expect(page.find('[data-testid="portfolio-value-chart"]').exists()).toBe(true),
      );
      expect(page.find('[data-testid="portfolio-value-chart"] svg path').exists()).toBe(true);
      expect(textOf(page.find('[data-testid="portfolio-value-chart"]'))).toContain('$2,600.00');
      expect(page.find('[data-testid="portfolio-chart-placeholder"]').exists()).toBe(false);
    });

    it('пустой портфель графика не обещает', async () => {
      servePortfolio(emptyPortfolioResponse);
      serveHistory([]);
      const page = await renderPage('portfolio-empty');
      await flushPromises();

      expect(page.find('[data-testid="portfolio-chart-placeholder"]').exists()).toBe(false);
    });
  });
});
