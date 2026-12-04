import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { registerCurrencySymbols, registerStablecoins } from '@/shared/lib/format/currency';
import { cryptoApi } from './cryptoApi';
import { cryptoQueryKeys } from './queryKeys';
import type { CryptoCurrency } from '../model/types';

/** Бэкенд обновляет курсы раз в 5 минут — чаще спрашивать незачем. */
export const RATES_REFRESH_MS = 5 * 60 * 1000;

function registerSymbols(currencies: CryptoCurrency[]): void {
  registerCurrencySymbols(currencies.map((c) => [c.code, c.symbol] as const));
  registerStablecoins(currencies.filter((c) => c.is_stablecoin).map((c) => c.code));
}

/**
 * Справочник выбранных криптовалют с курсом к USD. Заодно учит форматтер сумм тикерам, чтобы
 * вместо ключа валюты везде был «BTC».
 */
export function useCryptoCurrencies(
  userId: MaybeRefOrGetter<string | null>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const { data, isLoading, error } = useQuery({
    queryKey: cryptoQueryKeys.currencies(),
    queryFn: () => cryptoApi.getCurrencies(),
    staleTime: RATES_REFRESH_MS,
    refetchInterval: RATES_REFRESH_MS,
    enabled: computed(() => !!toValue(userId) && toValue(enabled)),
  });

  const currencies = computed(() => data.value ?? []);
  const byCode = computed(() => new Map(currencies.value.map((c) => [c.code, c])));

  watch(currencies, registerSymbols, { immediate: true });

  return { currencies, byCode, isLoading, error };
}

/** Выбор криптовалюты из каталога: бэкенд заносит её в справочник и отдаёт ключ валюты. */
export function useAddCryptoCurrency() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (catalogId: string) => cryptoApi.addCurrency(catalogId),
    onSuccess: (added) => {
      registerSymbols([added]);
      queryClient.setQueryData<CryptoCurrency[]>(cryptoQueryKeys.currencies(), (old) => [
        ...(old ?? []).filter((c) => c.code !== added.code),
        added,
      ]);
    },
  });
}
