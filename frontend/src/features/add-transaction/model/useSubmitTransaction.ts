import { notifyManager, useMutation, useQueryClient } from '@tanstack/vue-query';
import {
  transactionsApi,
  insertOperation,
  refreshAfterOperation,
  removeTransactionsFromCaches,
  transactionToastText,
  accountBalanceChange,
  balanceIn,
  transferFee,
  useOperationToast,
  type OperationToast,
} from '@/entities/transaction';
import { accountQueryKeys } from '@/entities/account';
import { debtsApi } from '@/entities/debt';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { HttpError } from '@/shared/api/http';
import type { ToastHandle } from '@/shared/ui';
import { useFeatureHints } from '@/features/feature-hints';
import { CATEGORY_IDS, categoryQueryKeys, getCategoryById } from '@/entities/category';
import { buildSecondPartPayload } from '@/features/payment-group/model/paymentParts';
import type { TransactionFormData } from './useTransactionForm';
import type { Transaction, AccountWithBalances, UserCategory } from '@/shared/api/database.types';

type NonDebtTransactionType = Exclude<TransactionFormData['type'], 'debt'>;

function assertNonDebt(
  formData: TransactionFormData,
): asserts formData is TransactionFormData & { type: NonDebtTransactionType } {
  if (formData.type === 'debt') {
    throw new Error('useSubmitTransaction does not handle debt type; use useDebtForm instead');
  }
}

const TRANSACTION_TYPE_LABELS: Record<NonDebtTransactionType, string> = {
  income: 'Доход',
  expense: 'Расход',
  transfer: 'Перевод',
};

interface SubmitPayload {
  userId: string;
  formData: TransactionFormData;
  /** Что submit() уже сделал до ухода с экрана: правка кэша и показанная плашка. */
  prepared?: SubmitContext;
  /** Без тостов: об итоге рассказывает вызывающий. */
  quiet?: boolean;
}

interface SubmitContext {
  /** Убирает операцию, показанную до ответа сервера; при повторе её нет. */
  undoDraft?: () => void;
  notice?: OperationToast;
}

function buildApiPayload(userId: string, formData: TransactionFormData) {
  assertNonDebt(formData);
  const isTransfer = formData.type === 'transfer';
  const categoryId = isTransfer ? CATEGORY_IDS.TRANSFER : formData.categoryId;

  const fee = transferFee(formData);

  return {
    user_id: userId,
    account_id: formData.accountId!,
    category_id: categoryId,
    // formData.amount — итог операции; при второй части сюда уходит только первая.
    ...buildSecondPartPayload(
      formData.amount,
      isTransfer ? null : formData.secondPart,
      formData.currency,
    ),
    currency: formData.currency,
    type: formData.type,
    description: formData.description || null,
    date: new Date(formData.date).toISOString(),
    to_account_id: isTransfer ? formData.toAccountId : null,
    to_amount: isTransfer ? formData.toAmount : null,
    to_currency: isTransfer ? formData.toCurrency : null,
    fee_amount: fee > 0 ? fee : undefined,
  };
}

let draftCount = 0;

/** Операция, какой её вернёт сервер, — чтобы показать до ответа. */
function draftOperation(userId: string, formData: TransactionFormData): Transaction {
  const payload = buildApiPayload(userId, formData);
  const { second_part: secondPart, fee_amount: _fee, ...row } = payload;
  // Черновики переживают перезапуск в сохранённом кэше — одного счётчика мало.
  const id = `temp-${Date.now()}-${++draftCount}`;
  return {
    ...row,
    id,
    created_at: new Date().toISOString(),
    is_debt_related: false,
    is_informational: false,
    debt_id: null,
    returned_amount: 0,
    net_amount: row.amount,
    has_debt_returns: false,
    payment_group_id: secondPart ? `${id}-group` : null,
    settlement_id: null,
    usd_value: null,
    payment_sibling: secondPart ? { id: `${id}-second`, ...secondPart } : null,
  };
}

export function useSubmitTransaction() {
  const operationToast = useOperationToast();
  const queryClient = useQueryClient();
  const { incrementCounter } = useFeatureHints();

  function cachedAccount(userId: string, accountId: string | null) {
    return queryClient
      .getQueryData<AccountWithBalances[]>(accountQueryKeys.list(userId))
      ?.find((account) => account.id === accountId);
  }

  /**
   * До ответа сервера: операция в кэше и плашка. `shown` — плашка прошлой попытки: при повторе
   * кэш не трогаем, первая попытка могла дойти, и тогда перезапрос её уже принёс.
   */
  function begin(
    userId: string,
    formData: TransactionFormData,
    { shown, quiet }: { shown?: ToastHandle; quiet?: boolean } = {},
  ): SubmitContext {
    const before = cachedAccount(userId, formData.accountId);
    const undoDraft = shown
      ? undefined
      : insertOperation(
          queryClient,
          userId,
          draftOperation(userId, formData),
          transferFee(formData),
        );
    const notice = quiet ? undefined : showPending(userId, formData, before, shown);
    return { undoDraft, notice };
  }

  /** `before` — счёт до правки кэша: плашка показывает остаток «до и после». */
  function showPending(
    userId: string,
    formData: TransactionFormData,
    before: AccountWithBalances | undefined,
    shown?: ToastHandle,
  ): OperationToast {
    assertNonDebt(formData);
    const { type, amount, currency, accountId, categoryId } = formData;
    const after = cachedAccount(userId, accountId);
    const accountName = after?.name ?? '';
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
      fallbackName: TRANSACTION_TYPE_LABELS[type],
      accountName,
    });
    const balance = accountBalanceChange(
      accountName,
      balanceIn(before, currency),
      balanceIn(after, currency),
      currency,
    );
    return operationToast.start(text, balance, shown);
  }

  const mutation = useMutation({
    mutationFn: async ({ userId, formData }: SubmitPayload) => {
      return transactionsApi.create(buildApiPayload(userId, formData));
    },

    onMutate: ({ userId, formData, prepared, quiet }: SubmitPayload): SubmitContext =>
      prepared ?? begin(userId, formData, { quiet }),

    onError: (error, { userId, formData, prepared }, context) => {
      context?.undoDraft?.();
      // Экран, который ждёт ответа, ещё открыт и хранит введённое: повтор — его кнопкой.
      const retry = (shown: ToastHandle) => submit(userId, formData, shown);
      context?.notice?.failed(error, prepared && retry);
    },

    onSuccess: (data, { userId, formData }, context) => {
      if (formData.type === 'expense') {
        incrementCounter('expenses_count');
      }
      // Вместо черновика — записанная операция с настоящим id: её уже можно открыть.
      notifyManager.batch(() => {
        context?.undoDraft?.();
        insertOperation(queryClient, userId, data, transferFee(formData));
      });
      context?.notice?.saved(() => rollbackTransaction(data.id, userId, data.payment_sibling?.id));
    },

    onSettled: (_data, _error, { userId }) => {
      void refreshAfterOperation(queryClient, userId);
    },
  });

  /**
   * Fire-and-forget submit: applies optimistic updates SYNCHRONOUSLY,
   * then fires API call in background. Safe to navigate immediately after.
   * `shown` — плашка неудачной попытки, когда это её «Повторить».
   */
  function submit(userId: string, form: TransactionFormData, shown?: ToastHandle) {
    // Копия: повторить могут, когда форма уже закрыта или заполняется заново.
    const formData = { ...form, secondPart: form.secondPart && { ...form.secondPart } };
    mutation.mutate({ userId, formData, prepared: begin(userId, formData, { shown }) });
  }

  /**
   * Awaitable submit: waits for API response (needed for split expense to get the created transaction).
   * Optimistic updates applied via onMutate (mutateAsync awaits it).
   */
  async function submitAndWait(
    userId: string,
    formData: TransactionFormData,
  ): Promise<Transaction | null> {
    try {
      return await mutation.mutateAsync({ userId, formData });
    } catch {
      return null;
    }
  }

  /** Как `submitAndWait`, но без тостов и с ошибкой наружу — для записи нескольких операций подряд. */
  function submitQuietly(userId: string, formData: TransactionFormData): Promise<Transaction> {
    return mutation.mutateAsync({ userId, formData, quiet: true });
  }

  /**
   * Rollback a created transaction and invalidate related caches.
   * Used by the undo toast and when split debt creation fails after the
   * transaction was already created. Returns false if the rollback failed.
   * `siblingId` — second part of a payment group, dropped from the caches together with the first.
   */
  async function rollbackTransaction(
    transactionId: string,
    userId: string,
    siblingId?: string | null,
  ): Promise<boolean> {
    try {
      // Open split debts linked to the transaction block its deletion on the
      // backend — remove them first.
      const debts = await debtsApi.getAll('active');
      const linkedDebts = debts.filter(
        (d) => d.source_transaction_id === transactionId && !d.is_closed,
      );
      for (const debt of linkedDebts) {
        await debtsApi.delete(debt.id);
      }

      try {
        await transactionsApi.delete(transactionId);
      } catch (e) {
        // Уже удалили из истории — отменять нечего.
        if (!(e instanceof HttpError && e.status === 404)) throw e;
      }
      removeTransactionsFromCaches(
        queryClient,
        userId,
        siblingId ? [transactionId, siblingId] : [transactionId],
      );

      if (linkedDebts.length > 0) {
        await invalidateDebtRelated(queryClient, userId);
      } else {
        void refreshAfterOperation(queryClient, userId);
      }
      return true;
    } catch (e) {
      console.error('Failed to rollback transaction:', e);
      // Partial cleanup may have happened — sync caches with the server state.
      await invalidateDebtRelated(queryClient, userId);
      operationToast.undoFailed();
      return false;
    }
  }

  return {
    isSubmitting: mutation.isPending,
    error: mutation.error,
    submit,
    submitAndWait,
    submitQuietly,
    rollbackTransaction,
  };
}
