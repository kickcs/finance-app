import { toValue, type MaybeRefOrGetter } from 'vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { Debt } from '@/shared/api/database.types';
import type { DebtUpdate } from '../model/types';
import { debtsApi, type OffsetResult } from './debtsApi';
import {
  snapshotDebtCaches,
  restoreDebtCaches,
  applyDebtUpdate,
  type DebtCacheSnapshot,
} from './debtCache';

/**
 * Правка Долга и Зачёт. Долг никогда не меняется в одиночку: за ним тянутся операция и баланс счёта,
 * поэтому после каждой мутации — `invalidateDebtRelated`. Выдача — в `useIssueDebt`.
 */
export function useDebtMutations(userId: MaybeRefOrGetter<string | null>) {
  const queryClient = useQueryClient();

  function invalidate(): Promise<void> | undefined {
    const uid = toValue(userId);
    return uid ? invalidateDebtRelated(queryClient, uid) : undefined;
  }

  /** Снимок всех кэшей долга — общий пролог оптимистичных мутаций. */
  async function snapshot(): Promise<{ snapshot: DebtCacheSnapshot }> {
    return { snapshot: await snapshotDebtCaches(queryClient) };
  }

  function rollback(context: { snapshot: DebtCacheSnapshot } | undefined) {
    if (context) restoreDebtCaches(queryClient, context.snapshot);
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: DebtUpdate }) =>
      debtsApi.update(id, updates),
    onMutate: async ({ id, updates }) => {
      const context = await snapshot();
      applyDebtUpdate(queryClient, id, updates);
      return context;
    },
    onError: (_err, _variables, context) => rollback(context),
    onSettled: invalidate,
  });

  // Зачёт считает сервер: он трогает несколько записей разом, и предсказать результат
  // на клиенте нечем. Ответ применяется как есть.
  const offsetMutation = useMutation({
    mutationFn: (pair: { id: string; personName: string; currency: string }) =>
      debtsApi.offset(pair.id, pair.personName, pair.currency),
    onSuccess: (result) => {
      for (const debt of result.debts) applyDebtUpdate(queryClient, debt.id, debt);
    },
    onSettled: invalidate,
  });

  return {
    updateDebt: (id: string, updates: DebtUpdate): Promise<Debt> =>
      updateMutation.mutateAsync({ id, updates }),
    /** `id` даёт `recordUnlessTaken`. */
    offsetDebts: (id: string, personName: string, currency: string): Promise<OffsetResult> =>
      offsetMutation.mutateAsync({ id, personName, currency }),
  };
}
