import { useQueryClient } from '@tanstack/vue-query';
import { accountQueryKeys } from '@/entities/account/api/queryKeys';
import { categoryQueryKeys } from '@/entities/category/api/queryKeys';
import { getCategoryById } from '@/entities/category/model/constants';
import type { AccountWithBalances, Transaction, UserCategory } from '@/shared/api/database.types';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { ToastHandle } from '@/shared/lib/composables/useToast';
import { roundAmount } from '@/shared/lib/format/currency';
import { undoOperation } from '../api/undoOperation';
import { balanceChanges, balanceIn, type OperationMoney } from '../lib/operationBalance';
import {
  accountBalanceChange,
  transactionToastText,
  useOperationToast,
  type OperationToast,
} from '../lib/transactionToast';

const FALLBACK_NAMES: Record<OperationMoney['type'], string> = {
  income: 'Доход',
  expense: 'Расход',
  transfer: 'Перевод',
};

/** Плашка записываемой операции: название категории и остаток счёта берёт из кэша. */
export function useOperationNotice() {
  const queryClient = useQueryClient();
  const operationToast = useOperationToast();

  /**
   * Вызывать до правки кэша. `shown` — плашка прошлой попытки; при повторе остаток не обещаем:
   * она могла дойти и уже его изменить.
   */
  function start(
    userId: string,
    operation: OperationMoney & { categoryId: string },
    { shown, isRepeat = false }: { shown?: ToastHandle; isRepeat?: boolean } = {},
  ): OperationToast {
    const { type, amount, currency, accountId, categoryId } = operation;
    const account = queryClient
      .getQueryData<AccountWithBalances[]>(accountQueryKeys.list(userId))
      ?.find((a) => a.id === accountId);
    // Категории пользователя живут под своими id: встроенный список их не знает.
    const category =
      queryClient
        .getQueryData<UserCategory[]>(categoryQueryKeys.list(userId))
        ?.find((c) => c.id === categoryId) ?? getCategoryById(categoryId);

    const text = transactionToastText({
      type,
      amount,
      currency,
      category,
      fallbackName: FALLBACK_NAMES[type],
      accountName: account?.name,
    });
    const before = balanceIn(account, currency);
    const after = balanceChanges(operation)
      .filter((change) => change.accountId === accountId && change.currency === currency)
      .reduce((balance, { delta }) => roundAmount(balance + delta, currency), before);
    const balance =
      account && !isRepeat
        ? accountBalanceChange(account.name, before, after, currency)
        : undefined;
    return operationToast.start(text, balance, shown);
  }

  /** «Отменить» записанную операцию; при отказе сервера говорит об этом сам. */
  async function undo(userId: string, operation: Transaction): Promise<boolean> {
    try {
      await undoOperation(queryClient, userId, operation);
      return true;
    } catch (e) {
      console.error('Failed to undo operation:', e);
      operationToast.undoFailed();
      return false;
    } finally {
      void invalidateDebtRelated(queryClient, userId);
    }
  }

  return { start, undo, undoFailed: operationToast.undoFailed };
}
