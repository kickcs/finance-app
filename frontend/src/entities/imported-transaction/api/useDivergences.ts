import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { refreshAfterOperation } from '@/entities/transaction/api/transactionCache';
import { importedTransactionsApi } from './importedTransactionsApi';
import { importedTransactionQueryKeys } from './queryKeys';
import type { Divergence } from '../model/types';

export function useDivergences(userId: MaybeRefOrGetter<string | null>) {
  const queryClient = useQueryClient();
  const queryKey = computed(() => importedTransactionQueryKeys.divergences(toValue(userId) ?? ''));

  const query = useQuery({
    queryKey,
    queryFn: () => importedTransactionsApi.getDivergences(),
    enabled: computed(() => Boolean(toValue(userId))),
    // Тот же шаг, что у инбокса: новое уведомление меняет и его, и сверку.
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKey.value });

  /** Решённое уходит с экрана сразу, не дожидаясь новой сверки. */
  async function drop({ card_mask }: Divergence) {
    await queryClient.cancelQueries({ queryKey: queryKey.value });
    queryClient.setQueryData<Divergence[]>(queryKey.value, (items) =>
      items?.filter((item) => item.card_mask !== card_mask),
    );
  }

  const hideMutation = useMutation({
    mutationFn: ({ card_mask, difference }: Divergence) =>
      importedTransactionsApi.hideDivergence(card_mask, difference),
    onSuccess: (_, divergence) => drop(divergence),
    onError: () => void refresh(),
  });

  const showMutation = useMutation({
    mutationFn: ({ card_mask }: Divergence) => importedTransactionsApi.showDivergence(card_mask),
    onSettled: refresh,
  });

  const alignMutation = useMutation({
    mutationFn: ({ divergence, id }: { divergence: Divergence; id: string }) =>
      importedTransactionsApi.alignBalance(divergence.card_mask, {
        id,
        difference: divergence.difference,
      }),
    onSuccess: async (_, { divergence }) => {
      await drop(divergence);
      const uid = toValue(userId);
      if (uid) void refreshAfterOperation(queryClient, uid);
    },
    onError: () => void refresh(),
  });

  return {
    divergences: computed(() => query.data.value ?? []),
    hideDivergence: hideMutation.mutateAsync,
    showDivergence: showMutation.mutateAsync,
    /** Отдаёт записанную корректировку. */
    alignBalance: (divergence: Divergence, id: string) =>
      alignMutation.mutateAsync({ divergence, id }),
  };
}
