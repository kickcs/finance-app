import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import type { CryptoCatalogCoin } from '../model/types';
import CryptoCoinChip from './CryptoCoinChip.vue';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

const usdt: CryptoCatalogCoin = {
  id: 'tether',
  code: 'CG:TETHER',
  symbol: 'USDT',
  name: 'Tether',
  icon_url: '/crypto/icons/tether',
};

const bitcoinResponse = {
  id: 'bitcoin',
  code: 'CG:BITCOIN',
  symbol: 'BTC',
  name: 'Bitcoin',
  iconUrl: '/crypto/icons/bitcoin',
};

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  await flushPromises();
});

function mountChip(
  modelValue: CryptoCatalogCoin | null = null,
  props: Record<string, unknown> = {},
) {
  wrapper = renderWithProviders(CryptoCoinChip, {
    props: { modelValue, suggestions: [usdt], ...props },
    attachTo: document.body,
  });
  return wrapper;
}

async function inSheet<T extends Element = HTMLElement>(selector: string): Promise<T> {
  let found: T | null = null;
  await vi.waitFor(() => {
    found = document.body.querySelector<T>(selector);
    expect(found).not.toBeNull();
  });
  return found!;
}

/** UInput прокидывает data-testid на обёртку или на сам input — ищем поле внутри. */
async function typeSearch(text: string) {
  const field = await inSheet('[data-testid="coin-sheet-search"]');
  const input = field.matches('input')
    ? (field as HTMLInputElement)
    : field.querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
}

describe('CryptoCoinChip', () => {
  it('без монеты приглашает выбрать', () => {
    const chip = mountChip().find('[data-testid="coin-chip"]');
    expect(chip.text()).toContain('Выбрать');
    expect(chip.attributes('aria-label')).toBe('Выбрать криптовалюту');
  });

  it('показывает тикер выбранной монеты', () => {
    expect(mountChip(usdt).find('[data-testid="coin-chip"]').text()).toContain('USDT');
  });

  it('монета из подсказок выбирается без поиска', async () => {
    const w = mountChip();
    await w.find('[data-testid="coin-chip"]').trigger('click');
    (await inSheet<HTMLButtonElement>('[data-testid="coin-sheet-suggestion-tether"]')).click();
    await flushPromises();
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([usdt]);
  });

  it('монета из каталога сначала встаёт в справочник', async () => {
    const added: string[] = [];
    server.use(
      http.get('*/api/crypto/catalog/search', () => HttpResponse.json([bitcoinResponse])),
      http.post('*/api/crypto/currencies', async ({ request }) => {
        added.push(((await request.json()) as { id: string }).id);
        return HttpResponse.json({
          ...bitcoinResponse,
          isStablecoin: false,
          usdRate: 100000,
          usdChange24h: 1,
          rateUpdatedAt: '2026-12-01T09:00:00.000Z',
        });
      }),
    );
    const w = mountChip();
    await w.find('[data-testid="coin-chip"]').trigger('click');

    await typeSearch('bitc');

    (await inSheet<HTMLButtonElement>('[data-testid="coin-sheet-catalog-bitcoin"]')).click();
    await vi.waitFor(() => expect(w.emitted('update:modelValue')).toBeTruthy());

    expect(added).toEqual(['bitcoin']);
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({
      code: 'CG:BITCOIN',
      symbol: 'BTC',
      usd_rate: 100000,
    });
  });

  it('монета, которая уже есть в подсказках, не дублируется из каталога', async () => {
    let searched = false;
    server.use(
      http.get('*/api/crypto/catalog/search', () => {
        searched = true;
        return HttpResponse.json([
          { ...bitcoinResponse, id: 'tether', code: 'CG:TETHER', symbol: 'USDT', name: 'Tether' },
        ]);
      }),
    );
    const w = mountChip();
    await w.find('[data-testid="coin-chip"]').trigger('click');
    await typeSearch('teth');

    await vi.waitFor(() => expect(searched).toBe(true));
    await flushPromises();
    expect(
      document.body.querySelector('[data-testid="coin-sheet-suggestion-tether"]'),
    ).not.toBeNull();
    expect(document.body.querySelector('[data-testid="coin-sheet-catalog-tether"]')).toBeNull();
  });

  it('только переданные монеты: без поиска, с остатком справа и точным значением в title', async () => {
    const details = { 'CG:TETHER': { text: '10 379,7 USDT', title: '10 379,71234567 USDT' } };
    const w = mountChip(usdt, { listOnly: true, details });
    await w.find('[data-testid="coin-chip"]').trigger('click');

    const row = await inSheet('[data-testid="coin-sheet-suggestion-tether"]');
    expect(row.textContent).toContain('10 379,7 USDT');
    expect(row.querySelector('[title="10 379,71234567 USDT"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="coin-sheet-search"]')).toBeNull();
  });

  it('исключённую монету не предлагает ни в подсказках, ни в каталоге', async () => {
    let searched = false;
    server.use(
      http.get('*/api/crypto/catalog/search', () => {
        searched = true;
        return HttpResponse.json([
          { ...bitcoinResponse, id: 'tether', code: 'CG:TETHER', symbol: 'USDT', name: 'Tether' },
          bitcoinResponse,
        ]);
      }),
    );
    const w = mountChip(null, { exclude: 'CG:TETHER' });
    await w.find('[data-testid="coin-chip"]').trigger('click');
    await typeSearch('te');

    await vi.waitFor(() => expect(searched).toBe(true));
    await inSheet('[data-testid="coin-sheet-catalog-bitcoin"]');
    expect(document.body.querySelector('[data-testid="coin-sheet-suggestion-tether"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="coin-sheet-catalog-tether"]')).toBeNull();
  });
});
