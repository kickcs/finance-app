import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { refDebounced } from '@vueuse/core';
import { useQuery } from '@tanstack/vue-query';
import { cryptoApi } from './cryptoApi';
import { cryptoQueryKeys } from './queryKeys';

/** Каталог ищется с двух символов: по одному выдача бессмысленно длинная. */
export const MIN_CATALOG_QUERY = 2;
const DEBOUNCE_MS = 300;
/** Каталог меняется редко, а бэкенд и так кэширует выдачу. */
const SEARCH_STALE_MS = 60 * 60 * 1000;

export function useCryptoCatalogSearch(query: MaybeRefOrGetter<string>) {
  const normalized = computed(() => toValue(query).trim().toLowerCase());
  const debounced = refDebounced(normalized, DEBOUNCE_MS);
  const enabled = computed(() => debounced.value.length >= MIN_CATALOG_QUERY);

  const { data, isFetching, error } = useQuery({
    queryKey: computed(() => cryptoQueryKeys.search(debounced.value)),
    queryFn: () => cryptoApi.searchCatalog(debounced.value),
    staleTime: SEARCH_STALE_MS,
    enabled,
    retry: false,
  });

  return {
    results: computed(() => (enabled.value ? (data.value ?? []) : [])),
    isSearching: computed(() => isFetching.value || normalized.value !== debounced.value),
    error,
  };
}
