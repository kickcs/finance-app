import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useQueries, useQuery } from '@tanstack/vue-query';
import { debtQueryKeys } from './queryKeys';
import { transactionsApi } from '@/entities/transaction';

export function useDebtTransactions(debtId: MaybeRefOrGetter<string | null>) {
  const id = computed(() => toValue(debtId));

  const { data, isLoading } = useQuery({
    queryKey: computed(() => debtQueryKeys.transactions(id.value ?? '')),
    queryFn: () => {
      if (!id.value) return [];
      return transactionsApi.getByDebtId(id.value);
    },
    enabled: computed(() => !!id.value),
  });

  const transactions = computed(() => {
    const items = data.value ?? [];
    return [...items].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
  });

  return { transactions, isLoading };
}

/**
 * Записи нескольких долгов сразу — для истории человека. Каждый долг под своим ключом,
 * поэтому экран долга потом открывается из того же кэша.
 */
export function useDebtsTransactions(
  debtIds: MaybeRefOrGetter<string[]>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const results = useQueries({
    queries: computed(() =>
      toValue(debtIds).map((id) => ({
        queryKey: debtQueryKeys.transactions(id),
        queryFn: () => transactionsApi.getByDebtId(id),
        enabled: toValue(enabled),
      })),
    ),
  });

  const transactions = computed(() => results.value.flatMap((r) => r.data ?? []));
  const isLoading = computed(() => results.value.some((r) => r.isLoading));

  return { transactions, isLoading };
}
