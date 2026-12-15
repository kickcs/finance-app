import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useInfiniteQuery, keepPreviousData } from '@tanstack/vue-query';
import { transactionQueryKeys } from './queryKeys';
import {
  transactionsApi,
  type TransactionFilters,
  type PaginatedResult,
  type PaginatedCursor,
} from './transactionsApi';
import type { Transaction } from '@/shared/api/database.types';

const PAGE_SIZE = 20;

const EMPTY_RESULT: PaginatedResult<Transaction> = { data: [], nextCursor: null, hasMore: false };

// Модульные функции читают uid и фильтры из ключа запроса, не удерживая setup компонента.
async function fetchTransactionsPage({
  queryKey,
  pageParam,
}: {
  queryKey: readonly unknown[];
  pageParam: PaginatedCursor | undefined;
}): Promise<PaginatedResult<Transaction>> {
  const uid = queryKey[2];
  if (typeof uid !== 'string' || !uid) return EMPTY_RESULT;

  const filters = queryKey[3] as TransactionFilters | undefined;
  return transactionsApi.getPaginated(uid, PAGE_SIZE, pageParam, filters);
}

function nextTransactionsPageParam(
  lastPage: PaginatedResult<Transaction>,
): PaginatedCursor | null | undefined {
  return lastPage.hasMore ? lastPage.nextCursor : undefined;
}

export function useInfiniteTransactions(
  userId: MaybeRefOrGetter<string | null>,
  filters?: MaybeRefOrGetter<TransactionFilters | undefined>,
) {
  const queryKey = computed(() => {
    const uid = toValue(userId);
    const f = toValue(filters);
    return uid ? transactionQueryKeys.infinite(uid, f) : transactionQueryKeys.all;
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
    queryFn: fetchTransactionsPage,
    initialPageParam: undefined as PaginatedCursor | undefined,
    getNextPageParam: nextTransactionsPageParam,
    enabled: computed(() => !!toValue(userId)),
    placeholderData: keepPreviousData,
  });

  // Flatten all pages into single array
  const transactions = computed(() => data.value?.pages.flatMap((page) => page.data) ?? []);

  const totalCount = computed(() => transactions.value.length);

  return {
    transactions,
    totalCount,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage: computed(() => hasNextPage.value ?? false),
    isFetchingNextPage: computed(() => isFetchingNextPage.value),
    isFetching: computed(() => isFetching.value),
    refetch,
  };
}
