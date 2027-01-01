import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { importedTransactionsApi } from './importedTransactionsApi';
import { importedTransactionQueryKeys } from './queryKeys';
import type { ImportedTransaction } from '../model/types';

interface InboxData {
  items: ImportedTransaction[];
  count: number;
}

export function useImportedTransactions(userId: MaybeRefOrGetter<string | null>) {
  const queryClient = useQueryClient();
  const enabled = computed(() => Boolean(toValue(userId)));
  const queryKey = computed(() => importedTransactionQueryKeys.inbox(toValue(userId) ?? ''));

  const inboxQuery = useQuery({
    queryKey,
    queryFn: () => importedTransactionsApi.getInbox(),
    enabled,
    // Poll while the tab is active so freshly forwarded operations surface on
    // their own (the History banner reads this same query). Vue Query keeps
    // refetchIntervalInBackground false by default — no polling on hidden tabs.
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const items = computed(() => inboxQuery.data.value?.items ?? []);
  const pendingCount = computed(() => inboxQuery.data.value?.count ?? 0);

  // Точечное удаление из кэша вместо инвалидации: полный рефетч инбокса
  // перерисовывал страницу подтверждения («моргание» между импортами).
  const removeFromInbox = (id: string) => {
    queryClient.setQueryData<InboxData>(queryKey.value, (old) =>
      old?.items.some((i) => i.id === id)
        ? { items: old.items.filter((i) => i.id !== id), count: Math.max(0, old.count - 1) }
        : old,
    );
  };

  const divergencesKey = computed(() =>
    importedTransactionQueryKeys.divergences(toValue(userId) ?? ''),
  );
  const refreshDivergences = () =>
    queryClient.invalidateQueries({ queryKey: divergencesKey.value });
  /** Между записью операции и закрытием импорта сервер считает её дважды: такой ответ не нужен. */
  const pauseDivergences = () => queryClient.cancelQueries({ queryKey: divergencesKey.value });

  /** Возвращает на место только свой элемент: соседние могли уйти, пока ждали ответа. */
  const restoreToInbox = (previous: InboxData | undefined, id: string) => {
    const index = previous?.items.findIndex((i) => i.id === id) ?? -1;
    if (!previous || index === -1) return;
    queryClient.setQueryData<InboxData>(queryKey.value, (old) => {
      if (!old) return previous;
      if (old.items.some((i) => i.id === id)) return old;
      const following = new Set(previous.items.slice(index + 1).map((i) => i.id));
      const nextIndex = old.items.findIndex((i) => following.has(i.id));
      const items = [...old.items];
      items.splice(nextIndex === -1 ? items.length : nextIndex, 0, previous.items[index]);
      return { items, count: old.count + 1 };
    });
  };

  /** Опрос, начатый до ответа сервера, вернул бы уже закрытый элемент — отменяем его. */
  const settleRemoved = async (id: string) => {
    await queryClient.cancelQueries({ queryKey: queryKey.value });
    removeFromInbox(id);
  };

  // Итог confirm/dismiss клиент знает заранее — элемент просто уходит из
  // инбокса, поэтому убираем его сразу (onMutate) и откатываем при ошибке,
  // не дожидаясь ответа сервера.
  const confirmMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { transactionId: string; accountId: string; toAccountId?: string };
    }) => importedTransactionsApi.confirm(id, payload),
    onMutate: async ({ id }) => {
      await pauseDivergences();
      await queryClient.cancelQueries({ queryKey: queryKey.value });
      const previous = queryClient.getQueryData<InboxData>(queryKey.value);
      removeFromInbox(id);
      return { previous };
    },
    onSuccess: async (res, { id }) => {
      await settleRemoved(id);
      // Сервер мог авто-подтвердить встречную ногу перевода — убираем и её.
      if (res.counterpartId) removeFromInbox(res.counterpartId);
      // confirm мог обновить маппинг карта→счёт — точечно освежаем только его.
      queryClient.invalidateQueries({
        queryKey: importedTransactionQueryKeys.cards(toValue(userId) ?? ''),
      });
    },
    onError: (_err, { id }, context) => restoreToInbox(context?.previous, id),
    onSettled: () => void refreshDivergences(),
  });

  const dismissMutation = useMutation({
    mutationFn: (id: string) => importedTransactionsApi.dismiss(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: queryKey.value });
      const previous = queryClient.getQueryData<InboxData>(queryKey.value);
      removeFromInbox(id);
      return { previous };
    },
    onSuccess: (_res, id) => settleRemoved(id),
    onError: (_err, id, context) => restoreToInbox(context?.previous, id),
    onSettled: () => void refreshDivergences(),
  });

  return {
    items,
    pendingCount,
    isLoading: inboxQuery.isLoading,
    error: inboxQuery.error,
    refetch: inboxQuery.refetch,
    confirmImported: (
      id: string,
      payload: { transactionId: string; accountId: string; toAccountId?: string },
    ) => confirmMutation.mutateAsync({ id, payload }),
    dismissImported: (id: string) => dismissMutation.mutateAsync(id),
    isConfirming: confirmMutation.isPending,
    isDismissing: dismissMutation.isPending,
  };
}
