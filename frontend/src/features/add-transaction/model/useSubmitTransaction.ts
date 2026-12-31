// frontend/src/features/add-transaction/model/useSubmitTransaction.ts
import {
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/vue-query';
import { useLocalStorage } from '@vueuse/core';
import {
  transactionsApi,
  transactionQueryKeys,
  buildPaymentSiblingRow,
  removeTransactionsFromCaches,
  transactionToastText,
  accountBalanceChange,
  type TransactionToastText,
} from '@/entities/transaction';
import { accountQueryKeys } from '@/entities/account';
import { debtsApi } from '@/entities/debt';
import {
  invalidateTransactionRelated,
  invalidateAccountRelated,
  invalidateDebtRelated,
} from '@/shared/api/invalidation';
import { getServerErrorMessage, HttpError } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import type { ToastBalance, ToastHandle } from '@/shared/lib/composables/useToast';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import { useFeatureHints } from '@/features/feature-hints';
import { CATEGORY_IDS, categoryQueryKeys, getCategoryById } from '@/entities/category';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { createClientId } from '@/shared/lib/utils';
import { buildSecondPartPayload } from '@/features/payment-group/model/paymentParts';
import type { TransactionFormData } from './useTransactionForm';
import { transferFee } from './transferFee';
import type { Transaction, AccountWithBalances, UserCategory } from '@/shared/api/database.types';
import type { MonthlyStats, PaginatedResult } from '@/entities/transaction/api/transactionsApi';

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
  /** Pre-computed snapshots from synchronous submit() path */
  precomputedSnapshots?: OptimisticSnapshots;
  /** Один на все попытки: если первая дошла, а ответ потерялся, сервер вернёт её же. */
  id?: string;
  /** Тост, показанный в submit() до ухода с экрана. */
  notice?: OperationNotice;
  /** Без тостов: об итоге рассказывает вызывающий. */
  quiet?: boolean;
}

/** Одна плашка на всю операцию: «записываем» в ней же сменяется итогом. */
interface OperationNotice {
  toast: ToastHandle;
  text: TransactionToastText;
}

type SubmitContext = OptimisticSnapshots & { notice?: OperationNotice };

interface OptimisticSnapshots {
  recentKey: readonly unknown[];
  listKey: readonly unknown[];
  accountsKey: readonly unknown[];
  monthlyStatsKey: readonly unknown[];
  infiniteByAccountKeys: readonly (readonly unknown[])[];
  previousRecent: Transaction[] | undefined;
  previousList: Transaction[] | undefined;
  previousAccounts: AccountWithBalances[] | undefined;
  previousMonthlyStats: MonthlyStats | undefined;
  previousInfiniteByAccount: (readonly [
    readonly unknown[],
    InfiniteData<PaginatedResult<Transaction>> | undefined,
  ])[];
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

/**
 * Только счета, реально затронутые операцией: вставка во все infinite-запросы утекла бы
 * в чужие и отфильтрованные списки — их подхватит invalidation в onSettled.
 */
function getAffectedAccountIds(formData: TransactionFormData): string[] {
  const isTransfer = formData.type === 'transfer';
  return [
    formData.accountId,
    ...(isTransfer && formData.toAccountId ? [formData.toAccountId] : []),
    ...(!isTransfer && formData.secondPart?.accountId ? [formData.secondPart.accountId] : []),
  ].filter((id): id is string => !!id);
}

function getCacheKeys(userId: string, formData: TransactionFormData) {
  assertNonDebt(formData);
  const txDate = new Date(formData.date);
  const accountIds = getAffectedAccountIds(formData);

  return {
    recentKey: transactionQueryKeys.recent(userId),
    listKey: transactionQueryKeys.list(userId),
    accountsKey: accountQueryKeys.list(userId),
    monthlyStatsKey: transactionQueryKeys.monthlyStats(
      userId,
      txDate.getFullYear(),
      txDate.getMonth() + 1,
    ),
    infiniteByAccountKeys: accountIds.map((id) => transactionQueryKeys.infiniteByAccount(id)),
  };
}

async function cancelRelatedQueries(
  queryClient: QueryClient,
  keys: Pick<
    OptimisticSnapshots,
    'recentKey' | 'listKey' | 'accountsKey' | 'monthlyStatsKey' | 'infiniteByAccountKeys'
  >,
) {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: keys.recentKey }),
    queryClient.cancelQueries({ queryKey: keys.listKey }),
    queryClient.cancelQueries({ queryKey: keys.accountsKey }),
    queryClient.cancelQueries({ queryKey: keys.monthlyStatsKey }),
    ...keys.infiniteByAccountKeys.map((key) => queryClient.cancelQueries({ queryKey: key })),
  ]);
}

/**
 * Synchronously snapshots current caches and applies optimistic updates.
 * All getQueryData/setQueryData operations are synchronous.
 */
function snapshotAndApplyOptimistic(
  queryClient: QueryClient,
  userId: string,
  formData: TransactionFormData,
): OptimisticSnapshots {
  const isTransfer = formData.type === 'transfer';
  const { second_part: secondPart, ...apiPayload } = buildApiPayload(userId, formData);

  const now = Date.now();
  const optimisticTx: Transaction = {
    ...apiPayload,
    id: `temp-${now}`,
    created_at: new Date(now).toISOString(),
    is_debt_related: false,
    is_informational: false,
    debt_id: null,
    returned_amount: 0,
    net_amount: apiPayload.amount,
    has_debt_returns: false,
    payment_group_id: secondPart ? `temp-group-${now}` : null,
    settlement_id: null,
    usd_value: null,
    payment_sibling: secondPart
      ? { id: `temp-${now}-second`, account_id: secondPart.account_id, amount: secondPart.amount }
      : null,
  };
  const optimisticRows = [optimisticTx, buildPaymentSiblingRow(optimisticTx)].filter(
    (t): t is Transaction => t !== null,
  );

  const keys = getCacheKeys(userId, formData);

  // Snapshot previous values (sync)
  const previousRecent = queryClient.getQueryData<Transaction[]>(keys.recentKey);
  const previousList = queryClient.getQueryData<Transaction[]>(keys.listKey);
  const previousAccounts = queryClient.getQueryData<AccountWithBalances[]>(keys.accountsKey);
  const previousMonthlyStats = queryClient.getQueryData<MonthlyStats>(keys.monthlyStatsKey);
  const previousInfiniteByAccount = keys.infiniteByAccountKeys.map(
    (key) =>
      [key, queryClient.getQueryData<InfiniteData<PaginatedResult<Transaction>>>(key)] as const,
  );

  // Apply optimistic updates (all sync)

  // 1. Prepend to recent transactions (both parts of a payment group)
  queryClient.setQueryData<Transaction[]>(keys.recentKey, (old) => [
    ...optimisticRows,
    ...(old ?? []).slice(0, 5 - optimisticRows.length),
  ]);

  // 2. Prepend to list
  queryClient.setQueryData<Transaction[]>(keys.listKey, (old) => [
    ...optimisticRows,
    ...(old ?? []),
  ]);

  // 3. Prepend to the affected account(s) infinite lists only — a blind
  // prepend into every infinite query also leaks into unrelated accounts and
  // filtered history views (category/search), which invalidation handles.
  // A payment group's parts go each into its own account's list; a transfer
  // shows up in both accounts' lists (outgoing and incoming).
  for (const accountId of getAffectedAccountIds(formData)) {
    const key = transactionQueryKeys.infiniteByAccount(accountId);
    const rows =
      optimisticRows.length > 1
        ? optimisticRows.filter((row) => row.account_id === accountId)
        : optimisticRows;
    queryClient.setQueryData<InfiniteData<PaginatedResult<Transaction>> | undefined>(key, (old) => {
      if (!old || old.pages.length === 0) return old;
      const newPages = [...old.pages];
      newPages[0] = {
        ...newPages[0],
        data: [...rows, ...newPages[0].data],
      };
      return { ...old, pages: newPages };
    });
  }

  // 4. Update account balance
  if (previousAccounts) {
    queryClient.setQueryData<AccountWithBalances[]>(keys.accountsKey, (old) => {
      if (!old) return old;
      return old.map((account) => {
        if (account.id === formData.accountId) {
          // С второй частью первый счёт получает только свою долю итога.
          let balanceChange = formData.type === 'income' ? apiPayload.amount : -apiPayload.amount;
          balanceChange -= transferFee(formData);
          return {
            ...account,
            balances: account.balances.map((b) =>
              b.currency === formData.currency ? { ...b, balance: b.balance + balanceChange } : b,
            ),
          };
        }
        if (secondPart && account.id === secondPart.account_id) {
          const balanceChange = formData.type === 'income' ? secondPart.amount : -secondPart.amount;
          return {
            ...account,
            balances: account.balances.map((b) =>
              b.currency === formData.currency ? { ...b, balance: b.balance + balanceChange } : b,
            ),
          };
        }
        if (
          isTransfer &&
          account.id === formData.toAccountId &&
          account.id !== formData.accountId &&
          formData.toAmount
        ) {
          return {
            ...account,
            balances: account.balances.map((b) =>
              b.currency === formData.toCurrency
                ? { ...b, balance: b.balance + formData.toAmount! }
                : b,
            ),
          };
        }
        return account;
      });
    });
  }

  // 5. Update monthly stats (only for non-transfer). Криптовалюту сервер считает в USD по снимку —
  // корзину с её кодом не дорисовываем, итог приедет с рефетчем.
  if (!isTransfer && previousMonthlyStats && isFiatCurrencyCode(formData.currency)) {
    queryClient.setQueryData<MonthlyStats>(keys.monthlyStatsKey, (old) => {
      if (!old) return old;
      if (formData.type === 'income') {
        return {
          ...old,
          total_income: old.total_income + formData.amount,
          income_by_currency: {
            ...old.income_by_currency,
            [formData.currency]: (old.income_by_currency[formData.currency] ?? 0) + formData.amount,
          },
        };
      }
      return {
        ...old,
        total_expense: old.total_expense + formData.amount,
        expense_by_currency: {
          ...old.expense_by_currency,
          [formData.currency]: (old.expense_by_currency[formData.currency] ?? 0) + formData.amount,
        },
      };
    });
  }

  return {
    ...keys,
    previousRecent,
    previousList,
    previousAccounts,
    previousMonthlyStats,
    previousInfiniteByAccount,
  };
}

function rollbackFromSnapshots(queryClient: QueryClient, snapshots: OptimisticSnapshots) {
  if (snapshots.previousRecent !== undefined) {
    queryClient.setQueryData(snapshots.recentKey, snapshots.previousRecent);
  }
  if (snapshots.previousList !== undefined) {
    queryClient.setQueryData(snapshots.listKey, snapshots.previousList);
  }
  if (snapshots.previousAccounts !== undefined) {
    queryClient.setQueryData(snapshots.accountsKey, snapshots.previousAccounts);
  }
  if (snapshots.previousMonthlyStats !== undefined) {
    queryClient.setQueryData(snapshots.monthlyStatsKey, snapshots.previousMonthlyStats);
  }
  for (const [key, data] of snapshots.previousInfiniteByAccount) {
    queryClient.setQueryData(key, data);
  }
}

function failureReason(error: unknown): string {
  const fallback = error instanceof HttpError ? 'Ошибка сервера' : 'Нет связи';
  return getServerErrorMessage(error) ?? fallback;
}

export function useSubmitTransaction() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { incrementCounter } = useFeatureHints();
  const isBalanceHidden = useLocalStorage(STORAGE_KEYS.BALANCE_HIDDEN, false);

  /**
   * Звать сразу после оптимистичной правки: остаток «до и после» берётся из кэша, а позже
   * в него войдут соседние операции. `shown` — плашка прошлой попытки, если это повтор.
   */
  function showPending(
    userId: string,
    formData: TransactionFormData,
    previousAccounts: AccountWithBalances[] | undefined,
    shown?: ToastHandle,
  ): OperationNotice {
    assertNonDebt(formData);
    const { type, amount, currency, accountId, categoryId } = formData;
    const accounts = queryClient.getQueryData<AccountWithBalances[]>(accountQueryKeys.list(userId));
    const accountIn = (list?: AccountWithBalances[]) => list?.find((a) => a.id === accountId);
    const balanceIn = (list?: AccountWithBalances[]) =>
      accountIn(list)?.balances.find((b) => b.currency === currency)?.balance;
    const accountName = accountIn(accounts)?.name ?? '';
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
    // При повторе остаток не показываем: первая попытка могла дойти и уже его изменить.
    const balance: ToastBalance | undefined =
      isBalanceHidden.value || shown
        ? undefined
        : accountBalanceChange(
            accountName,
            balanceIn(previousAccounts),
            balanceIn(accounts),
            currency,
          );
    const pending = {
      variant: 'pending' as const,
      title: text.amount,
      description: 'Записываем',
      mark: text.mark,
      balance,
      series: true,
      action: undefined,
    };
    shown?.update(pending);
    return { toast: shown ?? toast(pending), text };
  }

  const mutation = useMutation({
    mutationFn: async ({ userId, formData, id }: SubmitPayload) => {
      return transactionsApi.create({ ...buildApiPayload(userId, formData), id });
    },

    onMutate: async (variables: SubmitPayload): Promise<SubmitContext> => {
      const { userId, formData, precomputedSnapshots, notice, quiet } = variables;

      // Fire-and-forget path: snapshots already applied synchronously by submit()
      if (precomputedSnapshots) {
        await cancelRelatedQueries(queryClient, precomputedSnapshots);
        return { ...precomputedSnapshots, notice };
      }

      // submitAndWait path: cancel queries first, then apply optimistic updates
      const keys = getCacheKeys(userId, formData);
      await cancelRelatedQueries(queryClient, keys);
      const snapshots = snapshotAndApplyOptimistic(queryClient, userId, formData);
      return {
        ...snapshots,
        notice: quiet ? undefined : showPending(userId, formData, snapshots.previousAccounts),
      };
    },

    onError: (error, { userId, formData, precomputedSnapshots, id }, context) => {
      if (context) {
        rollbackFromSnapshots(queryClient, context);
      }
      if (!context?.notice) return;

      const { toast: shown, text } = context.notice;
      shown.update({
        variant: 'error',
        title: 'Не записали',
        description: `${text.amount}. ${failureReason(error)}`,
        // Экран, который ждёт ответа, ещё открыт и хранит введённое: повтор — его кнопкой.
        action: precomputedSnapshots
          ? { label: 'Повторить', onClick: () => submit(userId, formData, { shown, id }) }
          : undefined,
      });
    },

    onSuccess: (data, { userId, formData }, context) => {
      if (formData.type === 'expense') {
        incrementCounter('expenses_count');
      }
      if (!context?.notice) return;

      const { toast: shown, text } = context.notice;
      shown.update({
        variant: 'success',
        title: text.amount,
        description: text.details,
        action: {
          label: 'Отменить',
          doneTitle: 'Отменили',
          onClick: () => rollbackTransaction(data.id, userId, data.payment_sibling?.id),
        },
      });
    },

    onSettled: (_data, _error, { userId }) => {
      invalidateTransactionRelated(queryClient, userId);
      invalidateAccountRelated(queryClient, userId);
    },
  });

  /**
   * Fire-and-forget submit: applies optimistic updates SYNCHRONOUSLY,
   * then fires API call in background. Safe to navigate immediately after.
   * `retry` — прошлая попытка, когда это её «Повторить».
   */
  function submit(
    userId: string,
    form: TransactionFormData,
    { shown, id = createClientId() }: { shown?: ToastHandle; id?: string } = {},
  ) {
    // Копия: повторить могут, когда форма уже закрыта или заполняется заново.
    const formData = { ...form, secondPart: form.secondPart && { ...form.secondPart } };
    const precomputedSnapshots = snapshotAndApplyOptimistic(queryClient, userId, formData);
    const notice = showPending(userId, formData, precomputedSnapshots.previousAccounts, shown);
    mutation.mutate({ userId, formData, precomputedSnapshots, notice, id });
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
        invalidateTransactionRelated(queryClient, userId);
        invalidateAccountRelated(queryClient, userId);
      }
      return true;
    } catch (e) {
      console.error('Failed to rollback transaction:', e);
      // Partial cleanup may have happened — sync caches with the server state.
      await invalidateDebtRelated(queryClient, userId);
      toast({
        title: 'Не удалось отменить',
        description: 'Проверьте операцию в истории',
        variant: 'error',
      });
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
