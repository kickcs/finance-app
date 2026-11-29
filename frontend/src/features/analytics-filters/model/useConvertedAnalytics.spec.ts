import { describe, it, expect, afterEach, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockAnalyticsWithDataResponse } from '@/test/mocks/handlers/analytics';
import { useConvertedAnalytics } from './useConvertedAnalytics';

function mountAnalytics() {
  let result!: ReturnType<typeof useConvertedAnalytics>;
  const Harness = defineComponent({
    setup() {
      result = useConvertedAnalytics(
        { startDate: ref('2026-04-01'), endDate: ref('2026-04-30') },
        'UZS',
      );
      return () => h('div');
    },
  });
  renderWithProviders(Harness);
  return result;
}

function respondWith(body: Record<string, unknown>) {
  server.use(http.get('*/api/transactions/stats/analytics', () => HttpResponse.json(body)));
}

describe('useConvertedAnalytics — неполный итог', () => {
  afterEach(() => server.resetHandlers());

  it('помечает итог неполным, когда сервер не смог оценить часть криптовалюты', async () => {
    respondWith({ ...mockAnalyticsWithDataResponse, isIncomplete: true });
    const analytics = mountAnalytics();

    await vi.waitFor(() => expect(analytics.convertedExpense.value).toBe(250000));
    expect(analytics.isIncomplete.value).toBe(true);
  });

  it('без пометки сервера итог полный', async () => {
    respondWith({ ...mockAnalyticsWithDataResponse, isIncomplete: false });
    const analytics = mountAnalytics();

    await vi.waitFor(() => expect(analytics.convertedExpense.value).toBe(250000));
    await flushPromises();
    expect(analytics.isIncomplete.value).toBe(false);
  });
});
