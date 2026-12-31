import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue';
import { useRouter } from 'vue-router';
import { useLocalStorage } from '@vueuse/core';
import { useQueryClient, useMutation } from '@tanstack/vue-query';
import { useQuickActions, type QuickAction } from '@/features/configure-quick-action';
import { useKeyboardTrigger } from '@/shared/lib/composables';
import { useToast } from '@/shared/ui';
import type { ToastHandle } from '@/shared/lib/composables/useToast';
import type { AccountWithBalances } from '@/shared/api/database.types';
import { createClientId } from '@/shared/lib/utils';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import {
  transactionsApi,
  prependTransactionToRecent,
  removeTransactionFromCaches,
  transactionToastText,
  accountBalanceChange,
} from '@/entities/transaction';
import { accountQueryKeys, useAccounts } from '@/entities/account';
import { invalidateTransactionRelated, invalidateAccountRelated } from '@/shared/api/invalidation';

export function useDashboardQuickActions(
  allCategories: ComputedRef<Array<{ id: string; name: string; icon: string; color: string }>>,
  userId: MaybeRefOrGetter<string | null>,
) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { trigger: triggerKeyboard } = useKeyboardTrigger();
  const { toast } = useToast();
  const { getAccountById } = useAccounts(userId);
  const isBalanceHidden = useLocalStorage(STORAGE_KEYS.BALANCE_HIDDEN, false);

  const oneTapMutation = useMutation({
    mutationFn: (params: {
      id: string | undefined;
      accountId: string;
      categoryId: string;
      amount: number;
      currency: string;
      description: string;
    }) =>
      transactionsApi.create({
        id: params.id,
        user_id: toValue(userId)!,
        account_id: params.accountId,
        category_id: params.categoryId,
        amount: params.amount,
        currency: params.currency,
        type: 'expense',
        description: params.description,
        // Full timestamp, like the regular form: a bare YYYY-MM-DD date is
        // parsed as UTC midnight on the backend and lands on the wrong local
        // day for non-UTC users.
        date: new Date().toISOString(),
      }),
    // Операцию и остаток правим сразу по ответу, не дожидаясь перезапроса: следующий тап
    // считает «до и после» от этого остатка.
    onSuccess: (created) => {
      const uid = toValue(userId);
      if (!uid) return;
      prependTransactionToRecent(queryClient, uid, created);
      queryClient.setQueryData<AccountWithBalances[]>(accountQueryKeys.list(uid), (old) =>
        old?.map((account) =>
          account.id === created.account_id
            ? {
                ...account,
                balances: account.balances.map((b) =>
                  b.currency === created.currency
                    ? { ...b, balance: b.balance - created.amount }
                    : b,
                ),
              }
            : account,
        ),
      );
    },
    onSettled: () => {
      const uid = toValue(userId);
      if (!uid) return;
      void Promise.all([
        invalidateTransactionRelated(queryClient, uid),
        invalidateAccountRelated(queryClient, uid),
      ]);
    },
  });

  const {
    slots: quickActionSlots,
    hidden: quickActionsHidden,
    hintDismissed: quickActionsHintDismissed,
    isLoading: quickActionsLoading,
    dismissHint,
    editingAction,
    showModal: showQuickActionModal,
    handleSave,
    handleDelete,
  } = useQuickActions(userId);

  const categoryMap = computed(() => {
    const map = new Map<string, { name: string; icon: string; color: string }>();
    for (const cat of allCategories.value) {
      map.set(cat.id, { name: cat.name, icon: cat.icon, color: cat.color });
    }
    return map;
  });

  /** `retry` — прошлая попытка, когда это её «Повторить». Без счёта тап ничего не пишет. */
  async function createOneTap(
    action: QuickAction,
    amount: number,
    { shown, id = createClientId() }: { shown?: ToastHandle; id?: string } = {},
  ): Promise<void> {
    const account = getAccountById(action.accountId);
    if (!account) {
      shown?.dismiss();
      toast({
        title: 'Счёт не найден',
        description: 'Счёт этого быстрого действия удалён. Настройте действие заново.',
        variant: 'error',
      });
      return;
    }

    const { currency, balance } = account.balances[0] ?? { currency: 'USD', balance: undefined };
    const text = transactionToastText({
      type: 'expense',
      amount,
      currency,
      category: categoryMap.value.get(action.categoryId),
      fallbackName: action.label,
      accountName: account.name,
    });
    const pending = {
      variant: 'pending' as const,
      title: text.amount,
      description: 'Записываем',
      mark: text.mark,
      // При повторе остаток не показываем: первая попытка могла дойти и уже его изменить.
      balance:
        isBalanceHidden.value || shown
          ? undefined
          : accountBalanceChange(
              account.name,
              balance,
              balance === undefined ? undefined : balance - amount,
              currency,
            ),
      series: true,
      action: undefined,
    };
    shown?.update(pending);
    const notice = shown ?? toast(pending);

    try {
      const created = await oneTapMutation.mutateAsync({
        id,
        accountId: action.accountId,
        categoryId: action.categoryId,
        amount,
        currency,
        description: action.label,
      });
      notice.update({
        variant: 'success',
        title: text.amount,
        description: text.details,
        action: {
          label: 'Отменить',
          doneTitle: 'Отменили',
          onClick: () => undoOneTap(created.id),
        },
      });
    } catch {
      notice.update({
        variant: 'error',
        title: 'Не записали',
        description: text.amount,
        action: {
          label: 'Повторить',
          onClick: () => createOneTap(action, amount, { shown: notice, id }),
        },
      });
    }
  }

  async function undoOneTap(transactionId: string): Promise<boolean> {
    const uid = toValue(userId);
    if (!uid) return false;
    removeTransactionFromCaches(queryClient, uid, transactionId);
    try {
      await transactionsApi.delete(transactionId);
      await Promise.all([
        invalidateTransactionRelated(queryClient, uid),
        invalidateAccountRelated(queryClient, uid),
      ]);
      return true;
    } catch (e) {
      console.error('Failed to undo quick action transaction:', e);
      // Undo failed server-side — resync so the optimistically removed row comes back.
      await invalidateTransactionRelated(queryClient, uid);
      toast({
        title: 'Не удалось отменить',
        description: 'Проверьте операцию в истории',
        variant: 'error',
      });
      return false;
    }
  }

  async function handleClick(action: QuickAction | null) {
    if (!action) {
      editingAction.value = null;
      showQuickActionModal.value = true;
      return;
    }

    // One-tap: create transaction immediately if amount is set
    if (action.amount !== null && action.amount > 0) {
      // Double-tap guard: a second tap before the first request settles
      // would create a duplicate transaction.
      if (oneTapMutation.isPending.value) return;

      await createOneTap(action, action.amount);
      return;
    }

    // No amount: navigate to form
    triggerKeyboard();
    router.push(
      `/transactions/new?type=expense&categoryId=${action.categoryId}&accountId=${action.accountId}`,
    );
  }

  function handleLongPress(action: QuickAction | null) {
    if (!action) {
      editingAction.value = null;
      showQuickActionModal.value = true;
      return;
    }
    editingAction.value = action;
    showQuickActionModal.value = true;
  }

  return {
    quickActionSlots,
    quickActionsHidden,
    quickActionsHintDismissed,
    quickActionsLoading,
    dismissHint,
    showQuickActionModal,
    editingAction,
    categoryMap,
    handleClick,
    handleLongPress,
    handleSave,
    handleDelete,
  };
}
