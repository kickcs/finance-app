import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { server } from '@/test/mocks/server';
import { emptyPortfolioResponse } from '@/test/mocks/handlers/crypto';
import { portfolioFixture } from '@/test/fixtures/portfolio';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import PortfolioDesktopPage from './PortfolioDesktopPage.vue';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

// Шторка ленивая: первая трансформация её графа под нагрузкой дольше таймаута waitFor.
beforeAll(() => import('@/features/add-crypto/ui/AddCryptoSheet.vue'), 30_000);

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  setIsDesktopForTests(null);
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

async function renderPage(body: JsonBodyType, readyTestId: string) {
  server.use(
    http.get('*/api/crypto/portfolio', () => HttpResponse.json(body)),
    http.get('*/api/telegram-import/inbox', () => HttpResponse.json({ items: [], count: 0 })),
  );
  setIsDesktopForTests(true);
  const stub = { template: '<div />' };
  const router = createTestRouter([
    { path: '/', component: stub },
    { path: '/portfolio/:id', name: ROUTE_NAMES.PORTFOLIO_CURRENCY, component: stub },
    { path: '/import', name: ROUTE_NAMES.IMPORT_INBOX, component: stub },
  ]);
  wrapper = renderWithProviders(PortfolioDesktopPage, { router, provideAuth: { user: mockUser } });
  await vi.waitFor(() =>
    expect(wrapper!.find(`[data-testid="${readyTestId}"]`).exists()).toBe(true),
  );
  return wrapper;
}

const textOf = (w: NonNullable<typeof wrapper>, selector: string) =>
  w
    .find(selector)
    .text()
    .replace(/\u00a0/g, ' ');

describe('десктопный Портфель', () => {
  it('валюты идут таблицей, кольцо с итогом — в боковой колонке', async () => {
    const w = await renderPage(portfolioFixture, 'portfolio-summary');

    const btc = textOf(w, '[data-testid="portfolio-row-bitcoin"]');
    expect(btc).toContain('$100,000.00');
    expect(btc).toContain('$1,230.00');
    expect(btc).toContain('+$246.00');
    expect(btc).toContain('средняя $80,000.00');
    expect(textOf(w, '[data-testid="portfolio-row-tether"]')).toContain('Считается долларом');
    expect(w.find('aside [data-testid="portfolio-ring"]').exists()).toBe(true);
    expect(w.find('[data-testid="portfolio-closed-solana"]').exists()).toBe(true);
  });

  it('кнопка в шапке открывает шторку «Добавить криптовалюту»', async () => {
    const w = await renderPage(portfolioFixture, 'portfolio-summary');

    await w.find('[data-testid="portfolio-add"]').trigger('click');

    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-testid="add-crypto-form"]')).not.toBeNull(),
    );
  });

  it('в пустом портфеле тап по бирже открывает шторку с этой биржей', async () => {
    const w = await renderPage(emptyPortfolioResponse, 'portfolio-empty');

    await w.find('[data-testid="place-tile-okx"]').trigger('click');

    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-testid="place-chip"]')?.textContent).toContain(
        'OKX',
      ),
    );
  });
});
