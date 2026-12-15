import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useInfiniteQuery } from '@tanstack/vue-query';
import { debtQueryKeys } from './queryKeys';
import { debtsApi } from './debtsApi';
import type { DebtsFilters, DebtsPaginatedCursor, PaginatedDebtsResult } from '../model/types';

const PAGE_SIZE = 10;

const EMPTY_RESULT: PaginatedDebtsResult = {
  groups: [],
  totalSummary: { totalGiven: {}, totalTaken: {} },
  nextCursor: null,
  hasMore: false,
  totalDebtsCount: 0,
};

// Функции модульного уровня читают uid и фильтры из ключа, а не из замыкания
// setup: иначе `query.options` удерживал бы компонент до истечения gcTime.
async function fetchDebtsPage({
  queryKey,
  pageParam,
}: {
  queryKey: readonly unknown[];
  pageParam: DebtsPaginatedCursor | undefined;
}): Promise<PaginatedDebtsResult> {
  const uid = queryKey[2];
  if (typeof uid !== 'string' || !uid) return EMPTY_RESULT;

  const filters = queryKey[3] as DebtsFilters | undefined;
  return debtsApi.getPaginated(uid, PAGE_SIZE, pageParam, filters);
}

function nextDebtsPageParam(lastPage: PaginatedDebtsResult): DebtsPaginatedCursor | undefined {
  return lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined;
}

export function useInfiniteDebts(
  userId: MaybeRefOrGetter<string | null>,
  filters?: MaybeRefOrGetter<DebtsFilters | undefined>,
) {
  const queryKey = computed(() => {
    const uid = toValue(userId);
    const f = toValue(filters);
    return uid ? debtQueryKeys.infinite(uid, f) : debtQueryKeys.all;
  });

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetching,
    refetch,
  } = useInfiniteQuery({
    queryKey: queryKey,
    queryFn: fetchDebtsPage,
    initialPageParam: undefined as DebtsPaginatedCursor | undefined,
    getNextPageParam: nextDebtsPageParam,
    enabled: computed(() => !!toValue(userId)),
    // Прошлый ответ под новый фильтр не подставляем: вкладка «Закрытые» и
    // фильтр по человеку меняют ключ, и чужие строки успевали лечь под новый
    // заголовок со своим счётчиком. Возврат на уже виденный фильтр рисуется
    // мгновенно и без этого — из кэша по его ключу.
  });

  const groups = computed(() => data.value?.pages.flatMap((page) => page.groups) ?? []);

  const totalDebtsCount = computed(() => data.value?.pages[0]?.totalDebtsCount ?? 0);

  const totalSummary = computed(
    () =>
      data.value?.pages[0]?.totalSummary ?? {
        totalGiven: {},
        totalTaken: {},
      },
  );

  return {
    groups,
    totalDebtsCount,
    totalSummary,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage: computed(() => hasNextPage.value ?? false),
    isFetchingNextPage: computed(() => isFetchingNextPage.value),
    isFetching: computed(() => isFetching.value),
    refetch,
  };
}
