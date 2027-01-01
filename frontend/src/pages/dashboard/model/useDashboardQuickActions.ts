import { computed, ref, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue';
import { useRouter } from 'vue-router';
import { useQueryClient, useMutation } from '@tanstack/vue-query';
import { useQuickActions, type QuickAction } from '@/features/configure-quick-action';
import { useKeyboardTrigger } from '@/shared/lib/composables';
import { useToast, type ToastHandle } from '@/shared/ui';
import {
  transactionsApi,
  insertOperation,
  refreshAfterOperation,
  removeTransactionFromCaches,
  transactionToastText,
  accountBalanceChange,
  useOperationToast,
} from '@/entities/transaction';
import { useAccounts } from '@/entities/account';
import { recordOnce, type RecordKey } from '@/shared/api/recordOnce';

export function useDashboardQuickActions(
  allCategories: ComputedRef<Array<{ id: string; name: string; icon: string; color: string }>>,
  userId: MaybeRefOrGetter<string | null>,
) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { trigger: triggerKeyboard } = useKeyboardTrigger();
  const { toast } = useToast();
  const operationToast = useOperationToast();
  const { getAccountById } = useAccounts(userId);

  const oneTapMutation = useMutation({
    mutationFn: (params: {
      id: string;
      date: string;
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
        date: params.date,
      }),
    // Операцию и остаток правим сразу по ответу, не дожидаясь перезапроса: следующий тап
    // считает «до и после» от этого остатка.
    onSuccess: (created) => {
      const uid = toValue(userId);
      if (uid) insertOperation(queryClient, uid, created);
    },
    onSettled: () => {
      const uid = toValue(userId);
      if (uid) void refreshAfterOperation(queryClient, uid);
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

  /** `attempt` — от прошлой попытки, когда это её «Повторить»: она могла дойти. */
  async function createOneTap(
    action: QuickAction,
    amount: number,
    attempt?: { shown: ToastHandle; date: string; key: RecordKey },
  ): Promise<void> {
    // Полное время, а не день: голую дату сервер прочтёт как полночь UTC.
    const { shown, date = new Date().toISOString(), key = ref(null) } = attempt ?? {};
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
    const after = balance === undefined ? undefined : balance - amount;
    const change = accountBalanceChange(account.name, balance, after, currency);
    const notice = operationToast.start(text, change, shown);

    try {
      const { recorded } = await recordOnce(key, (id) =>
        oneTapMutation.mutateAsync({
          id,
          date,
          accountId: action.accountId,
          categoryId: action.categoryId,
          amount,
          currency,
          description: action.label,
        }),
      );
      notice.saved(() => undoOneTap(recorded.id));
    } catch (e) {
      notice.failed(e, (handle) => createOneTap(action, amount, { shown: handle, date, key }));
    }
  }

  async function undoOneTap(transactionId: string): Promise<boolean> {
    const uid = toValue(userId);
    if (!uid) return false;
    removeTransactionFromCaches(queryClient, uid, transactionId);
    try {
      await transactionsApi.delete(transactionId);
      void refreshAfterOperation(queryClient, uid);
      return true;
    } catch (e) {
      console.error('Failed to undo quick action transaction:', e);
      // Undo failed server-side — resync so the optimistically removed row comes back.
      void refreshAfterOperation(queryClient, uid);
      operationToast.undoFailed();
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
