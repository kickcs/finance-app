import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { cryptoApi } from './cryptoApi';
import { cryptoQueryKeys } from './queryKeys';

const HOUR_MS = 60 * 60 * 1000;

/** Ряд дневных снимков стоимости портфеля; новая точка появляется раз в сутки. */
export function usePortfolioHistory(userId: MaybeRefOrGetter<string | null>) {
  const { data, isLoading, error } = useQuery({
    queryKey: computed(() => cryptoQueryKeys.portfolioHistory(toValue(userId) ?? '')),
    queryFn: () => cryptoApi.getPortfolioHistory(),
    staleTime: HOUR_MS,
    enabled: computed(() => !!toValue(userId)),
  });

  return { points: computed(() => data.value ?? []), isLoading, error };
}
