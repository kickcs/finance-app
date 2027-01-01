import { hashKey, type QueryClient, type InfiniteData } from '@tanstack/vue-query';
import { transactionQueryKeys } from './queryKeys';
import type {
  PaginatedResult,
  TransactionFilters,
  TransactionUpdates,
  TransactionsSummary,
} from './transactionsApi';
import type { AccountWithBalances, Transaction } from '@/shared/api/database.types';
import { invalidateAccountRelated, invalidateTransactionRelated } from '@/shared/api/invalidation';
import { accountQueryKeys } from '@/entities/account/api/queryKeys';
import { applyBalanceDelta } from '@/entities/account/lib/applyBalanceDelta';
import { balanceChanges, type BalanceChange } from '../lib/operationBalance';
import { buildPaymentSiblingRow, paymentTotal, planPaymentGroupEdit } from '../lib/paymentGroup';

type InfinitePages = InfiniteData<PaginatedResult<Transaction>>;

/** Строки операции: оплата с двух счетов — это две связанные строки. */
function operationRows(operation: Transaction): Transaction[] {
  const sibling = buildPaymentSiblingRow(operation);
  return sibling ? [operation, sibling] : [operation];
}

function operationChanges(operation: Transaction, fee: number): BalanceChange[] {
  const { type, payment_sibling: sibling } = operation;
  // Такие записи живут только в истории и счета не двигают.
  if (type === 'adjustment' || operation.is_informational) return [];
  return balanceChanges({
    type,
    accountId: operation.account_id,
    amount: paymentTotal(operation),
    currency: operation.currency,
    secondPart: sibling && { accountId: sibling.account_id, amount: sibling.amount },
    toAccountId: operation.to_account_id,
    toAmount: operation.to_amount,
    toCurrency: operation.to_currency,
    feeAmount: fee,
  });
}

function shiftBalances(queryClient: QueryClient, userId: string, changes: BalanceChange[]) {
  queryClient.setQueryData<AccountWithBalances[]>(
    accountQueryKeys.list(userId),
    (accounts) => accounts && changes.reduce(applyBalanceDelta, accounts),
  );
}

/** Порядок сервера: сначала позже по дате, потом позже по времени записи. */
function isNewer(a: Transaction, b: Transaction): boolean {
  const byDate = Date.parse(a.date) - Date.parse(b.date);
  return byDate !== 0 ? byDate > 0 : Date.parse(a.created_at) > Date.parse(b.created_at);
}

interface Page {
  data: Transaction[];
  hasMore: boolean;
}

/** Ставит строки на их место по дате; место за пределами загруженного — не вставляет. */
function placeInPages<T extends Page>(pages: T[], rows: Transaction[]): T[] {
  const found = pages.findIndex((page) => page.data.some((t) => !isNewer(t, rows[0])));
  const pageIndex = found >= 0 ? found : pages.length - 1;
  const page = pages[pageIndex];
  if (!page || (found < 0 && page.hasMore)) return pages;
  const at = found >= 0 ? page.data.findIndex((t) => !isNewer(t, rows[0])) : page.data.length;
  const data = [...page.data.slice(0, at), ...rows, ...page.data.slice(at)];
  return pages.map((old, index) => (index === pageIndex ? { ...page, data } : old));
}

/**
 * Записанная операция — сразу в «последние», в ленты своих счетов и в остатки, не дожидаясь
 * перезапроса. В ленты с фильтрами вслепую не вставляем: их обновит `refreshAfterOperation`,
 * и звать его обязательно — летящие загрузки этих списков здесь отменяются, иначе их ответ
 * затёр бы правку. Операцию, которая уже в кэше, второй раз не пишет.
 * @param fee комиссия перевода: в самой операции её нет
 * @returns откат к состоянию до записи
 */
export function insertOperation(
  queryClient: QueryClient,
  userId: string,
  operation: Transaction,
  fee = 0,
): () => void {
  const recentKey = transactionQueryKeys.recentPrefix(userId);
  const rows = operationRows(operation);
  const accountIds = rows.flatMap((row) => [row.account_id, row.to_account_id]);
  const feeds = [...new Set(accountIds)]
    .filter((id) => id !== null)
    .map((id) => ({
      key: transactionQueryKeys.infiniteByAccount(id),
      rows: rows.filter((row) => row.account_id === id || row.to_account_id === id),
    }));

  const isCached = () =>
    [
      ...queryClient.getQueriesData<Transaction[]>({ queryKey: recentKey }).map(([, list]) => list),
      ...feeds.flatMap(({ key }) =>
        queryClient.getQueryData<InfinitePages>(key)?.pages.map((page) => page.data),
      ),
    ].some((list) => list?.some((row) => row.id === operation.id));
  if (isCached()) return () => {};

  for (const queryKey of [recentKey, accountQueryKeys.list(userId), ...feeds.map((f) => f.key)]) {
    void queryClient.cancelQueries({ queryKey });
  }

  for (const [key] of queryClient.getQueriesData({ queryKey: recentKey })) {
    const limit = Number(key.at(-1));
    queryClient.setQueryData<Transaction[]>(
      key,
      (list) => list && placeInPages([{ data: list, hasMore: list.length >= limit }], rows)[0].data,
    );
  }
  for (const feed of feeds) {
    queryClient.setQueryData<InfinitePages>(
      feed.key,
      (old) => old && { ...old, pages: placeInPages(old.pages, feed.rows) },
    );
  }
  const changes = operationChanges(operation, fee);
  shiftBalances(queryClient, userId, changes);

  const wasPlaced = isCached();
  // Откат возвращает только свою операцию: снимок стёр бы соседнюю, записанную следом.
  return () => {
    // Строки уже нет — перезапрос принёс списки и остатки сервера, возвращать нечего.
    if (wasPlaced && !isCached()) return;
    removeTransactionsFromCaches(
      queryClient,
      userId,
      rows.map((row) => row.id),
    );
    shiftBalances(
      queryClient,
      userId,
      changes.map((change) => ({ ...change, delta: -change.delta })),
    );
  };
}

/** После ответа сервера на любую запись операций: всё, что считается из операций и остатков. */
export async function refreshAfterOperation(queryClient: QueryClient, userId: string) {
  await Promise.all([
    invalidateTransactionRelated(queryClient, userId),
    invalidateAccountRelated(queryClient, userId),
  ]);
}

/**
 * Snapshot every cache entry that may hold `userId`'s transactions, for rollback on error.
 * Итоги выборки входят сюда же: их число меняется вместе со строками.
 */
export function snapshotTransactionCaches(queryClient: QueryClient, userId: string) {
  return [
    ...queryClient.getQueriesData<Transaction[]>({
      queryKey: transactionQueryKeys.recentPrefix(userId),
    }),
    ...queryClient.getQueriesData<InfinitePages>({
      queryKey: transactionQueryKeys.infinitePrefix(),
    }),
    ...queryClient.getQueriesData<TransactionsSummary>({
      queryKey: transactionQueryKeys.summaryPrefix(),
    }),
  ];
}

export function restoreTransactionCaches(
  queryClient: QueryClient,
  snapshot: ReturnType<typeof snapshotTransactionCaches>,
) {
  for (const [key, data] of snapshot) {
    queryClient.setQueryData(key, data);
  }
}

/** Patch a transaction's fields wherever it's cached. */
export function patchTransactionInCaches(
  queryClient: QueryClient,
  userId: string,
  id: string,
  patch: Partial<Transaction>,
) {
  queryClient.setQueriesData<Transaction[]>(
    { queryKey: transactionQueryKeys.recentPrefix(userId) },
    (old) => old?.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  );
  const patchPages = (old: InfinitePages | undefined) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        data: page.data.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      })),
    };
  };
  queryClient.setQueriesData<InfinitePages>(
    { queryKey: transactionQueryKeys.infinitePrefix() },
    patchPages,
  );
}

/** Remove transactions wherever they're cached. Balances are refreshed via invalidation, not here. */
export function removeTransactionsFromCaches(
  queryClient: QueryClient,
  userId: string,
  ids: readonly string[],
) {
  const removed = new Set(ids);
  queryClient.setQueriesData<Transaction[]>(
    { queryKey: transactionQueryKeys.recentPrefix(userId) },
    (old) => old?.filter((t) => !removed.has(t.id)),
  );
  const removeFromPages = (old: InfinitePages | undefined) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        data: page.data.filter((t) => !removed.has(t.id)),
      })),
    };
  };
  queryClient.setQueriesData<InfinitePages>(
    { queryKey: transactionQueryKeys.infinitePrefix() },
    removeFromPages,
  );
}

/**
 * Уменьшить итог ленты `filters`; суммы по валютам неизвестны — `totals` сбрасывается, лишь когда
 * выборка опустела. Сколько строк потеряли другие фильтры, неизвестно — их итоги устаревают.
 */
export function shrinkSummaryCaches(
  queryClient: QueryClient,
  userId: string,
  filters: TransactionFilters,
  removedCount: number,
) {
  const key = transactionQueryKeys.summary(userId, filters);
  queryClient.setQueryData<TransactionsSummary>(key, (old) => {
    if (!old) return old;
    const count = Math.max(0, old.count - removedCount);
    return {
      ...old,
      count,
      eligible_count: Math.max(0, old.eligible_count - removedCount),
      totals: count === 0 ? [] : old.totals,
    };
  });
  const keyHash = hashKey(key);
  void queryClient.invalidateQueries({
    queryKey: [...transactionQueryKeys.summaryPrefix(), userId],
    predicate: (query) => query.queryHash !== keyHash,
  });
}

/** Строки, загруженные лентой именно под `filters`; пока фильтр не загружен — пусто. */
export function cachedFilterRows(
  queryClient: QueryClient,
  userId: string,
  filters: TransactionFilters,
): Transaction[] {
  const data = queryClient.getQueryData<InfinitePages>(
    transactionQueryKeys.infinite(userId, filters),
  );
  return data?.pages.flatMap((page) => page.data) ?? [];
}

/** Remove a single transaction wherever it's cached. */
export function removeTransactionFromCaches(queryClient: QueryClient, userId: string, id: string) {
  removeTransactionsFromCaches(queryClient, userId, [id]);
}

/**
 * Optimistically apply an edit: the row itself plus, for an operation paid from
 * two accounts, its sibling (shared fields, new account/amount, or removal).
 */
export function applyTransactionUpdateToCaches(
  queryClient: QueryClient,
  userId: string,
  transaction: Transaction,
  updates: TransactionUpdates,
) {
  const plan = planPaymentGroupEdit(transaction, updates);
  patchTransactionInCaches(queryClient, userId, transaction.id, plan.row);
  const siblingId = transaction.payment_sibling?.id;
  if (!siblingId) return;
  if (plan.sibling) patchTransactionInCaches(queryClient, userId, siblingId, plan.sibling);
  if (plan.dropSibling) removeTransactionFromCaches(queryClient, userId, siblingId);
}
