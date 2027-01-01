import { http, HttpResponse } from 'msw';

export const mockDivergenceResponse = {
  accountId: 'acc-1',
  cardMask: '*0001',
  currency: 'UZS',
  bankBalance: 700_000,
  appBalance: 1_000_000,
  difference: -300_000,
  pendingCount: 2,
  lastMatchedAt: '2026-12-10T09:20:00.000Z' as string | null,
  divergedAt: '2026-12-10T10:05:00.000Z',
  divergedMerchant: 'KORZINKA',
};

/** Обычно остатки сходятся. */
export const divergenceHandlers = [serveDivergences([])];

export function serveDivergences(items: (typeof mockDivergenceResponse)[]) {
  return http.get('*/api/telegram-import/divergences', () => HttpResponse.json({ items }));
}
