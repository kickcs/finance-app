import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { registerCurrencySymbols, registerStablecoins } from '@/shared/lib/format/currency';
import { cryptoApi } from './cryptoApi';
import { cryptoQueryKeys } from './queryKeys';
import { RATES_REFRESH_MS } from './useCryptoCurrencies';

/**
 * Портфель считается на сервере из истории операций при каждом запросе; после операций его
 * сбрасывает общая инвалидация, а по таймеру он подтягивает свежие курсы.
 */
export function useCryptoPortfolio(userId: MaybeRefOrGetter<string | null>) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: computed(() => cryptoQueryKeys.portfolio(toValue(userId) ?? '')),
    queryFn: () => cryptoApi.getPortfolio(),
    staleTime: RATES_REFRESH_MS,
    refetchInterval: RATES_REFRESH_MS,
    enabled: computed(() => !!toValue(userId)),
  });

  const portfolio = computed(() => data.value ?? null);

  // Количество подписывается тикером, а не ключом валюты, даже если справочник ещё не загружен.
  watch(
    portfolio,
    (value) => {
      if (!value) return;
      registerCurrencySymbols(value.positions.map((p) => [p.code, p.symbol] as const));
      registerStablecoins(value.positions.filter((p) => p.is_stablecoin).map((p) => p.code));
    },
    { immediate: true },
  );

  return { portfolio, isLoading, error, refetch };
}
