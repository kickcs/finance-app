import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { RouterView } from 'vue-router';
import { renderWithProviders, mockUser, createTestRouter, bodyText } from '@/test/test-utils';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { server } from '@/test/mocks/server';
import { emptyPortfolioResponse } from '@/test/mocks/handlers/crypto';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { mockAccountResponse, mockSecondAccountResponse } from '@/test/mocks/handlers/accounts';
import { portfolioFixture, positionFixture } from '@/test/fixtures/portfolio';
import { balanceResponse, cryptoCurrencyResponse } from '@/test/fixtures/crypto';
import PortfolioPage from './PortfolioPage.vue';
import PortfolioCurrencyPage from './currency/PortfolioCurrencyPage.vue';

vi.mock('@/app/router', () => ({
  goBackOr: vi.fn(),
  transitionName: { value: 'fade' },
  resetOnboardingVerified: vi.fn(),
}));

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

// Шторка ленивая: первая трансформация её графа под нагрузкой дольше таймаута waitFor.
beforeAll(() => import('@/features/add-crypto/ui/AddCryptoSheet.vue'), 30_000);

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

function serveInbox(items: JsonBodyType[]) {
  server.use(
    http.get('*/api/telegram-import/inbox', () =>
      HttpResponse.json({ items, count: items.length }),
    ),
  );
}

beforeEach(() => serveInbox([]));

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
    { path: '/import', name: ROUTE_NAMES.IMPORT_INBOX, component: stub },
  ]);
  wrapper = renderWithProviders(PortfolioPage, { router, provideAuth: { user: mockUser } });
  await vi.waitFor(() =>
    expect(wrapper!.find(`[data-testid="${readyTestId}"]`).exists()).toBe(true),
  );
  return { page: wrapper, router };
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

/** Справочник монет пользователя: обе монеты выбираются из подсказок, без поиска. */
const currenciesHandler = http.get('*/api/crypto/currencies', () =>
  HttpResponse.json([
    cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100000),
    cryptoCurrencyResponse('CG:TETHER', 'USDT', 1),
  ]),
);

/**
 * Сервер, на котором записанная крипта действительно попадает в портфель: счёт места
 * создаётся, начальная позиция или перевод на него видны в позициях.
 */
function serveAddCryptoFlow() {
  const calls = {
    accounts: [] as Record<string, unknown>[],
    openings: [] as Record<string, unknown>[],
    transfers: [] as Record<string, unknown>[],
  };
  let portfolio: JsonBodyType = emptyPortfolioResponse;
  const holdIn = (accountId: string, accountName: string, amount: number, usdCost: number) => {
    portfolio = {
      ...emptyPortfolioResponse,
      totalUsdValue: amount * 100000,
      totalValue: amount * 100000 * 12800,
      positions: [
        positionFixture({
          quantity: amount,
          accounts: [{ accountId, accountName, quantity: amount }],
          averageUsdPrice: usdCost / amount,
          usdValue: amount * 100000,
          usdCost,
          unrealizedUsdProfit: amount * 100000 - usdCost,
          unrealizedProfitPercent: ((amount * 100000 - usdCost) / usdCost) * 100,
          share: 1,
        }),
      ],
    };
  };
  server.use(
    http.get('*/api/accounts', () =>
      HttpResponse.json([
        { ...mockAccountResponse, balances: [balanceResponse('acc-1', 'UZS', 5_000_000)] },
      ]),
    ),
    currenciesHandler,
    http.get('*/api/crypto/portfolio', () => HttpResponse.json(portfolio)),
    http.post('*/api/accounts', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      calls.accounts.push(body);
      return HttpResponse.json({
        ...mockAccountResponse,
        id: 'acc-place',
        name: body.name,
        balances: [],
      });
    }),
    http.post('*/api/transactions/opening-position', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      calls.openings.push(body);
      const amount = body.amount as number;
      holdIn(
        body.accountId as string,
        'Binance',
        amount,
        (body.usdValue as number | undefined) ?? amount * 100000,
      );
      return HttpResponse.json({
        ...mockTransactionResponse,
        type: 'adjustment',
        categoryId: 'opening_position',
        amount,
        currency: body.currency,
      });
    }),
    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      calls.transfers.push(body);
      return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-buy', type: 'transfer' });
    }),
  );
  return calls;
}

/** Поле суммы «билета» внутри блока шторки. */
async function typeAmount(block: string, value: string) {
  typeInto(await inSheet(`[data-testid="${block}"] [data-testid="ticket-amount-input"]`), value);
  await flushPromises();
}

async function pickCoin(id: string) {
  (
    await inSheet<HTMLButtonElement>(
      '[data-testid="add-crypto-received"] [data-testid="coin-chip"]',
    )
  ).click();
  (await inSheet<HTMLButtonElement>(`[data-testid="coin-sheet-suggestion-${id}"]`)).click();
  await flushPromises();
}

/** Вкладки reka переключаются по mousedown, а не по click. */
async function switchMode(label: string) {
  await inSheet('[data-testid="add-crypto-form"] [role="tab"]');
  const tab = [
    ...document.body.querySelectorAll('[data-testid="add-crypto-form"] [role="tab"]'),
  ].find((t) => t.textContent?.includes(label))!;
  tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  await vi.waitFor(() => expect(tab.getAttribute('data-state')).toBe('active'));
}

const submitButton = () => inSheet<HTMLButtonElement>('[data-testid="add-crypto-submit"]');

/** Текст без неразрывных пробелов: разряды сумм иначе не сверить литералом. */
const textOf = (el: { text(): string }) => el.text().replace(/\u00a0/g, ' ');

describe('Портфель', () => {
  it('строит строки валют из ответа API', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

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
    const { page } = await renderPage();

    const usdt = page.find('[data-testid="portfolio-row-tether"]');
    expect(usdt.text()).toContain('Считается долларом');
    expect(usdt.find('[data-testid="profit-badge"]').exists()).toBe(false);
  });

  it('у валюты без курса нет ни стоимости, ни прибыли', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

    const pepe = page.find('[data-testid="portfolio-row-pepe"]');
    expect(pepe.text()).toContain('Нет курса');
    expect(pepe.find('[data-testid="profit-badge"]').exists()).toBe(false);
  });

  it('кольцо долей строится из стоимости позиций в фирменных цветах', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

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
    const { page } = await renderPage();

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
    const { page } = await renderPage();

    const center = textOf(page.find('[data-testid="portfolio-ring-center"]'));
    expect(center).toMatch(/31,49 млн/);
    expect(center).toContain('$2,460.00');
  });

  it('общая нереализованная прибыль в USD и процентах без стейблкоинов', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

    const summary = textOf(page.find('[data-testid="portfolio-profit"]'));
    expect(summary).toContain('+$46.00');
    expect(summary).toContain('+2,1%');
    expect(summary).toContain('без стейблкоинов');
  });

  it('неполный итог помечен и называет валюты без курса', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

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
    const { page } = await renderPage();

    const note = textOf(page.find('[data-testid="portfolio-rate-note"]'));
    expect(note).not.toContain('Итог неполный');
    expect(note).toMatch(/По курсу на/);
  });

  it('полностью проданная валюта видна отдельно с реализованной прибылью', async () => {
    servePortfolio(portfolioFixture);
    const { page } = await renderPage();

    expect(page.find('[data-testid="portfolio-row-solana"]').exists()).toBe(false);
    const closed = page.find('[data-testid="portfolio-closed-solana"]');
    expect(textOf(closed)).toContain('SOL');
    expect(textOf(closed)).toContain('+$50.00');
  });

  describe('пустой портфель', () => {
    it('спрашивает, где лежит криптовалюта, и предлагает места и свой счёт', async () => {
      const { page } = await renderPage('portfolio-empty');

      const empty = page.find('[data-testid="portfolio-empty"]');
      expect(empty.text()).toContain('Где лежит ваша криптовалюта?');
      expect(empty.find('[data-testid="place-tile-binance"]').text()).toContain('Binance');
      expect(empty.find('[data-testid="place-tile-other"]').exists()).toBe(true);
      expect(empty.find('[data-testid="portfolio-empty-existing"]').text()).toBe(
        'У меня уже есть счёт для криптовалюты',
      );
      // Неразобранных списаний нет — нечего и предлагать.
      expect(empty.find('[data-testid="portfolio-empty-inbox"]').exists()).toBe(false);
    });

    it('карточка «Покупали с карты?» считает списания в подтверждении и ведёт туда', async () => {
      const item = (id: string, type: string) => ({
        id,
        type,
        amount: -100000,
        currency: 'UZS',
        merchant: null,
        cardMask: '*0541',
        occurredAt: '2026-12-03T10:00:00.000Z',
        balanceAfter: null,
        status: 'pending',
        transactionId: null,
        suggestedAccountId: 'acc-1',
        suggestedCategoryId: null,
        createdAt: '2026-12-03T10:00:00.000Z',
      });
      serveInbox([item('imp-1', 'expense'), item('imp-2', 'expense'), item('imp-3', 'income')]);
      const { page, router } = await renderPage('portfolio-empty');

      await vi.waitFor(() =>
        expect(page.find('[data-testid="portfolio-empty-inbox"]').exists()).toBe(true),
      );
      const card = page.find('[data-testid="portfolio-empty-inbox"]');
      expect(card.find('[data-testid="portfolio-empty-inbox-count"]').text()).toBe('2');
      expect(card.text()).toContain('Покупали с карты?');

      await card.trigger('click');
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.IMPORT_INBOX));
    });

    it('тап по бирже открывает шторку с ней местом, счёт для неё помечен новым', async () => {
      const { page } = await renderPage('portfolio-empty');

      await page.find('[data-testid="place-tile-bybit"]').trigger('click');

      const chip = await inSheet('[data-testid="place-chip"]');
      expect(chip.textContent).toContain('Bybit');
      expect(chip.querySelector('[data-testid="place-chip-badge"]')?.textContent?.trim()).toBe(
        'новый',
      );
    });

    it('«У меня уже есть счёт» ставит местом существующий счёт, а не тот, с которого платят', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const { page } = await renderPage('portfolio-empty');

      await page.find('[data-testid="portfolio-empty-existing"]').trigger('click');

      await vi.waitFor(() =>
        expect(document.body.querySelector('[data-testid="place-chip"]')?.textContent).toContain(
          'Накопления',
        ),
      );
      expect(
        document.body.querySelector('[data-testid="place-chip-badge"]')?.textContent?.trim(),
      ).toBe('ваш');
    });
  });

  it('«Уже было»: счёт биржи появляется сам, позиция сразу видна со средней ценой', async () => {
    const calls = serveAddCryptoFlow();
    const { page } = await renderPage('portfolio-empty');
    await page.find('[data-testid="place-tile-binance"]').trigger('click');

    await switchMode('Уже было');
    await pickCoin('bitcoin');
    await typeAmount('add-crypto-received', '0.5');
    await typeAmount('add-crypto-paid', '30000');
    (await submitButton()).click();

    await vi.waitFor(() => expect(calls.openings).toHaveLength(1));
    expect(calls.accounts).toEqual([
      expect.objectContaining({ name: 'Binance', color: '#F0B90B', balances: [] }),
    ]);
    expect(calls.openings[0]).toMatchObject({
      accountId: 'acc-place',
      currency: 'CG:BITCOIN',
      amount: 0.5,
      usdValue: 30000,
    });
    expect(new Date(calls.openings[0].date as string).toString()).not.toBe('Invalid Date');

    await vi.waitFor(() =>
      expect(page.find('[data-testid="portfolio-row-bitcoin"]').exists()).toBe(true),
    );
    expect(textOf(page.find('[data-testid="portfolio-row-bitcoin"]'))).toContain(
      'средняя $60,000.00',
    );
  });

  it('«+» в шапке: перевод со счёта на биржу записывается переводом', async () => {
    const calls = serveAddCryptoFlow();
    const { page } = await renderPage('portfolio-empty');
    await page.find('[data-testid="portfolio-add"]').trigger('click');

    const submit = await submitButton();
    expect(submit.disabled).toBe(true);

    await typeAmount('add-crypto-sent', '1300000');
    await pickCoin('tether');
    await typeAmount('add-crypto-received', '100');
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    expect(bodyText()).toContain('≈ $100.00 по сегодняшнему курсу');
    submit.click();

    await vi.waitFor(() => expect(calls.transfers).toHaveLength(1));
    expect(calls.transfers[0]).toMatchObject({
      accountId: 'acc-1',
      type: 'transfer',
      amount: 1300000,
      currency: 'UZS',
      toAccountId: 'acc-place',
      toAmount: 100,
      toCurrency: 'CG:TETHER',
    });
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-testid="add-crypto-form"]')).toBeNull(),
    );
  });

  it('перевод записан, а уведомление не закрылось: шторка заморожена, повтор только закрывает его', async () => {
    const calls = serveAddCryptoFlow();
    const now = new Date().toISOString();
    serveInbox([
      {
        id: 'imp-1',
        type: 'expense',
        amount: -1300000,
        currency: 'UZS',
        merchant: 'P2P',
        cardMask: '*0541',
        occurredAt: now,
        balanceAfter: null,
        status: 'pending',
        transactionId: null,
        suggestedAccountId: 'acc-1',
        suggestedCategoryId: null,
        createdAt: now,
      },
    ]);
    const confirms: string[] = [];
    server.use(
      http.post('*/api/telegram-import/inbox/:id/confirm', ({ params }) => {
        confirms.push(params.id as string);
        return confirms.length === 1
          ? HttpResponse.json({ message: 'boom' }, { status: 500 })
          : HttpResponse.json({ success: true, counterpartId: null });
      }),
    );
    const { page } = await renderPage('portfolio-empty');
    await page.find('[data-testid="portfolio-add"]').trigger('click');

    await typeAmount('add-crypto-sent', '1300000');
    (await inSheet<HTMLButtonElement>('[data-testid="import-link-action"]')).click();
    await flushPromises();
    await pickCoin('tether');
    await typeAmount('add-crypto-received', '100');
    const submit = await submitButton();
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    submit.click();
    await vi.waitFor(() => expect(confirms).toHaveLength(1));

    const button = (selector: string) => document.body.querySelector<HTMLButtonElement>(selector)!;
    await vi.waitFor(() => expect(button('[data-testid="source-chip"]').disabled).toBe(true));
    expect(button('[data-testid="import-link-action"]').disabled).toBe(true);
    expect(button('[data-testid="place-chip"]').disabled).toBe(true);
    expect(button('[data-testid="add-crypto-received"] [data-testid="coin-chip"]').disabled).toBe(
      true,
    );
    expect(
      document.body.querySelector(
        '[data-testid="add-crypto-received"] [data-testid="ticket-amount-input"]',
      ),
    ).toBeNull();

    submit.click();
    await vi.waitFor(() => expect(confirms).toHaveLength(2));
    expect(calls.transfers).toHaveLength(1);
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
      const { page } = await renderPage();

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
      const { page } = await renderPage();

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
      const { page } = await renderPage('portfolio-empty');
      await flushPromises();

      expect(page.find('[data-testid="portfolio-chart-placeholder"]').exists()).toBe(false);
    });
  });
});
