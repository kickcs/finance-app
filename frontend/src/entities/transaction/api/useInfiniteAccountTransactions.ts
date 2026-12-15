import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useInfiniteQuery } from '@tanstack/vue-query';
import { transactionQueryKeys } from './queryKeys';
import { transactionsApi, type PaginatedResult, type PaginatedCursor } from './transactionsApi';
import type { Transaction } from '@/shared/api/database.types';

const PAGE_SIZE = 20;

const EMPTY_RESULT: PaginatedResult<Transaction> = { data: [], nextCursor: null, hasMore: false };

// Модульная функция берёт id счёта из ключа запроса, не удерживая setup компонента.
async function fetchAccountTransactionsPage({
  queryKey,
  pageParam,
}: {
  queryKey: readonly unknown[];
  pageParam: PaginatedCursor | undefined;
}): Promise<PaginatedResult<Transaction>> {
  const accountId = queryKey[3];
  if (typeof accountId !== 'string' || !accountId) return EMPTY_RESULT;

  return transactionsApi.getByAccountPaginated(accountId, PAGE_SIZE, pageParam);
}

function nextAccountTransactionsPageParam(
  lastPage: PaginatedResult<Transaction>,
): PaginatedCursor | null | undefined {
  return lastPage.hasMore ? lastPage.nextCursor : undefined;
}

export function useInfiniteAccountTransactions(accountId: MaybeRefOrGetter<string | null>) {
  const queryKey = computed(() => {
    const id = toValue(accountId);
    return id ? transactionQueryKeys.infiniteByAccount(id) : transactionQueryKeys.all;
  });

  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } =
    useInfiniteQuery({
      queryKey: queryKey,
      queryFn: fetchAccountTransactionsPage,
      initialPageParam: undefined as PaginatedCursor | undefined,
      getNextPageParam: nextAccountTransactionsPageParam,
      enabled: computed(() => !!toValue(accountId)),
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
    refetch,
  };
}
