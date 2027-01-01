import { describe, it, expect, beforeEach, vi } from 'vitest';
import { queryClient } from '@/shared/api/queryClient';
import { transactionQueryKeys } from './queryKeys';
import {
  applyTransactionUpdateToCaches,
  insertOperation,
  patchTransactionInCaches,
  removeTransactionsFromCaches,
  restoreTransactionCaches,
  shrinkSummaryCaches,
  cachedFilterRows,
  snapshotTransactionCaches,
} from './transactionCache';
import type { TransactionsSummary } from './transactionsApi';
import { accountQueryKeys } from '@/entities/account';
import type { AccountWithBalances, Transaction } from '@/shared/api/database.types';

const USER_ID = 'user-1';

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    user_id: USER_ID,
    account_id: 'acc-1',
    category_id: 'cat-groceries',
    amount: 25000,
    currency: 'UZS',
    type: 'expense',
    description: null,
    date: '2025-06-01T00:00:00.000Z',
    created_at: '2025-06-01T12:00:00.000Z',
    is_debt_related: false,
    is_informational: false,
    debt_id: null,
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    returned_amount: 0,
    net_amount: 25000,
    has_debt_returns: false,
    payment_group_id: null,
    settlement_id: null,
    usd_value: null,
    payment_sibling: null,
    ...overrides,
  };
}

const SEARCH_KEY = transactionQueryKeys.infinite(USER_ID, { search: 'groceries' });

function seedSearchCache(tx: Transaction) {
  queryClient.setQueryData(SEARCH_KEY, {
    pages: [{ data: [tx], nextCursor: null, hasMore: false }],
    pageParams: [undefined],
  });
}

describe('transactionCache: search results', () => {
  beforeEach(() => {
    queryClient.clear();
  });

  // Найденное — та же лента с фильтром `search`: правки с других экранов доходят и до неё.
  it('patches a transaction inside the cached search results', () => {
    seedSearchCache(makeTransaction({ id: 'tx-search' }));

    patchTransactionInCaches(queryClient, USER_ID, 'tx-search', { description: 'Updated' });

    const cached = queryClient.getQueryData<{ pages: { data: Transaction[] }[] }>(SEARCH_KEY);
    expect(cached?.pages[0].data[0].description).toBe('Updated');
  });

  it('removes a transaction from the cached search results', () => {
    seedSearchCache(makeTransaction({ id: 'tx-search-del' }));

    removeTransactionsFromCaches(queryClient, USER_ID, ['tx-search-del']);

    const cached = queryClient.getQueryData<{ pages: { data: Transaction[] }[] }>(SEARCH_KEY);
    expect(cached?.pages[0].data).toEqual([]);
  });
});

// ── Оплата с двух счетов: две строки с общим payment_group_id ───────────────

function makeGroup() {
  const first = makeTransaction({
    id: 'tx-a',
    amount: 60000,
    net_amount: 60000,
    description: 'Ужин',
    payment_group_id: 'grp-1',
    payment_sibling: { id: 'tx-b', account_id: 'acc-2', amount: 40000 },
  });
  const second = makeTransaction({
    id: 'tx-b',
    account_id: 'acc-2',
    amount: 40000,
    net_amount: 40000,
    description: 'Ужин',
    payment_group_id: 'grp-1',
    payment_sibling: { id: 'tx-a', account_id: 'acc-1', amount: 60000 },
  });
  return { first, second };
}

type Pages = { pages: { data: Transaction[] }[] };

function seedGroup() {
  const { first, second } = makeGroup();
  queryClient.setQueryData(transactionQueryKeys.recent(USER_ID, 10), [first, second]);
  queryClient.setQueryData(transactionQueryKeys.infinite(USER_ID), {
    pages: [{ data: [first, second], nextCursor: null, hasMore: false }],
    pageParams: [undefined],
  });
  return { first, second };
}

const recentIds = () =>
  queryClient
    .getQueryData<Transaction[]>(transactionQueryKeys.recent(USER_ID, 10))
    ?.map((t) => t.id);
const infiniteRows = () =>
  queryClient.getQueryData<Pages>(transactionQueryKeys.infinite(USER_ID))!.pages[0].data;

describe('transactionCache: payment group', () => {
  beforeEach(() => {
    queryClient.clear();
  });

  it('removeTransactionsFromCaches drops every given id from recent and infinite lists', () => {
    seedGroup();

    removeTransactionsFromCaches(queryClient, USER_ID, ['tx-a', 'tx-b']);

    expect(recentIds()).toEqual([]);
    expect(infiniteRows()).toEqual([]);
  });

  it('applyTransactionUpdateToCaches carries shared fields to the sibling row', () => {
    const { first } = seedGroup();

    applyTransactionUpdateToCaches(queryClient, USER_ID, first, { description: 'Обед' });

    const rows = infiniteRows();
    expect(rows.map((t) => t.description)).toEqual(['Обед', 'Обед']);
    expect(rows[1]).toMatchObject({ account_id: 'acc-2', amount: 40000 });
  });

  it('applyTransactionUpdateToCaches updates the sibling account and amount from second_part', () => {
    const { first } = seedGroup();

    applyTransactionUpdateToCaches(queryClient, USER_ID, first, {
      amount: 70000,
      second_part: { account_id: 'acc-3', amount: 30000 },
    });

    const [a, b] = infiniteRows();
    expect(a).toMatchObject({ amount: 70000, net_amount: 70000 });
    expect(a.payment_sibling).toEqual({ id: 'tx-b', account_id: 'acc-3', amount: 30000 });
    expect(b).toMatchObject({ account_id: 'acc-3', amount: 30000, net_amount: 30000 });
    expect(b.payment_sibling).toEqual({ id: 'tx-a', account_id: 'acc-1', amount: 70000 });
  });

  it('applyTransactionUpdateToCaches removes the sibling row when second_part is null', () => {
    const { first } = seedGroup();

    applyTransactionUpdateToCaches(queryClient, USER_ID, first, {
      amount: 100000,
      second_part: null,
    });

    const rows = infiniteRows();
    expect(rows.map((t) => t.id)).toEqual(['tx-a']);
    expect(rows[0]).toMatchObject({
      amount: 100000,
      net_amount: 100000,
      payment_group_id: null,
      payment_sibling: null,
    });
    expect(recentIds()).toEqual(['tx-a']);
  });

  it('applyTransactionUpdateToCaches works when editing the second part row', () => {
    const { second } = seedGroup();

    applyTransactionUpdateToCaches(queryClient, USER_ID, second, { category_id: 'cat-cafe' });

    expect(infiniteRows().map((t) => t.category_id)).toEqual(['cat-cafe', 'cat-cafe']);
  });
});

// ── Запись новой операции ───────────────────────────────────────────────────

describe('transactionCache: insertOperation', () => {
  const HOME = transactionQueryKeys.recent(USER_ID, 10);
  const FORM = transactionQueryKeys.recent(USER_ID, 50);
  const feed = (accountId: string) => transactionQueryKeys.infiniteByAccount(accountId);

  const seed = (key: readonly unknown[], rows: Transaction[], hasMore = false) =>
    queryClient.setQueryData(key, {
      pages: [{ data: rows, nextCursor: null, hasMore }],
      pageParams: [undefined],
    });
  const seedAccounts = (...accounts: [id: string, balances: Record<string, number>][]) =>
    queryClient.setQueryData(
      accountQueryKeys.list(USER_ID),
      accounts.map(([id, balances]) => ({
        id,
        balances: Object.entries(balances).map(([currency, balance]) => ({ currency, balance })),
      })),
    );

  const recent = (key: readonly unknown[] = HOME) =>
    queryClient.getQueryData<Transaction[]>(key)?.map((t) => t.id);
  const feedIds = (key: readonly unknown[]) =>
    queryClient.getQueryData<Pages>(key)?.pages.flatMap((page) => page.data.map((t) => t.id));
  const balances = () =>
    queryClient
      .getQueryData<AccountWithBalances[]>(accountQueryKeys.list(USER_ID))
      ?.map((account) => Object.fromEntries(account.balances.map((b) => [b.currency, b.balance])));

  const day = (date: string, id = date) =>
    makeTransaction({ id, date: `2025-06-${date}T09:00:00.000Z` });

  beforeEach(() => {
    queryClient.clear();
  });

  it('ставит строку во все «последние», а незагруженные списки не выдумывает', () => {
    queryClient.setQueryData(HOME, []);
    queryClient.setQueryData(FORM, []);

    insertOperation(queryClient, USER_ID, makeTransaction());

    expect([recent(HOME), recent(FORM)]).toEqual([['tx-1'], ['tx-1']]);
    expect(feedIds(feed('acc-1'))).toBeUndefined();
    expect(balances()).toBeUndefined();
  });

  it('операция задним числом встаёт на место по дате', () => {
    queryClient.setQueryData(HOME, [day('20'), day('10')]);

    insertOperation(queryClient, USER_ID, day('15'));
    insertOperation(queryClient, USER_ID, day('01'));
    insertOperation(queryClient, USER_ID, day('20', 'same-day-later'));

    expect(recent()).toEqual(['same-day-later', '20', '15', '10', '01']);
  });

  it('старше всего загруженного — не вставляет: её место дальше', () => {
    const full = transactionQueryKeys.recent(USER_ID, 2);
    queryClient.setQueryData(full, [day('20'), day('10')]);
    seed(feed('acc-1'), [day('20'), day('10')], true);

    insertOperation(queryClient, USER_ID, day('01'));

    expect(recent(full)).toEqual(['20', '10']);
    expect(feedIds(feed('acc-1'))).toEqual(['20', '10']);
  });

  it('оплата с двух счетов: каждая часть — в ленту своего счёта и со своей суммой', () => {
    queryClient.setQueryData(HOME, []);
    for (const id of ['acc-1', 'acc-2', 'acc-other']) seed(feed(id), []);
    seedAccounts(
      ['acc-1', { UZS: 100_000 }],
      ['acc-2', { UZS: 70_000 }],
      ['acc-other', { UZS: 1 }],
    );

    insertOperation(queryClient, USER_ID, makeGroup().first);

    expect(recent()).toEqual(['tx-a', 'tx-b']);
    expect(['acc-1', 'acc-2', 'acc-other'].map((id) => feedIds(feed(id)))).toEqual([
      ['tx-a'],
      ['tx-b'],
      [],
    ]);
    expect(balances()).toEqual([{ UZS: 40_000 }, { UZS: 30_000 }, { UZS: 1 }]);
  });

  it('перевод виден в лентах обоих счетов, комиссия уходит с первого', () => {
    seed(feed('acc-1'), []);
    seed(feed('acc-2'), []);
    seedAccounts(['acc-1', { UZS: 100_000 }], ['acc-2', { USD: 5 }]);

    const transfer = makeTransaction({
      type: 'transfer',
      to_account_id: 'acc-2',
      to_amount: 2,
      to_currency: 'USD',
    });
    insertOperation(queryClient, USER_ID, transfer, 1000);

    expect([feedIds(feed('acc-1')), feedIds(feed('acc-2'))]).toEqual([['tx-1'], ['tx-1']]);
    expect(balances()).toEqual([{ UZS: 74_000 }, { USD: 7 }]);
  });

  it('в ленты с фильтрами вслепую не вставляет', () => {
    seed(SEARCH_KEY, []);
    seed(transactionQueryKeys.infinite(USER_ID), []);

    insertOperation(queryClient, USER_ID, makeTransaction());

    expect(feedIds(SEARCH_KEY)).toEqual([]);
    expect(feedIds(transactionQueryKeys.infinite(USER_ID))).toEqual([]);
  });

  it('операция уже в кэше: второй строки нет, остаток второй раз не сдвигается', () => {
    queryClient.setQueryData(HOME, []);
    seedAccounts(['acc-1', { UZS: 100_000 }]);

    insertOperation(queryClient, USER_ID, makeTransaction());
    const undoRepeat = insertOperation(queryClient, USER_ID, makeTransaction());
    expect(balances()).toEqual([{ UZS: 75_000 }]);

    undoRepeat();
    expect(recent()).toEqual(['tx-1']);
    expect(balances()).toEqual([{ UZS: 75_000 }]);
  });

  it('информационная запись остаток не двигает', () => {
    seedAccounts(['acc-1', { UZS: 100_000 }]);
    insertOperation(queryClient, USER_ID, makeTransaction({ is_informational: true }));
    expect(balances()).toEqual([{ UZS: 100_000 }]);
  });

  it('корректировка двигает остаток: её знак — в is_debt_related', () => {
    seedAccounts(['acc-1', { UZS: 100_000 }]);
    const down = makeTransaction({ type: 'adjustment', amount: 30_000, is_debt_related: true });
    insertOperation(queryClient, USER_ID, down);
    expect(balances()).toEqual([{ UZS: 70_000 }]);
  });

  it('откат снимает только свою операцию, соседняя остаётся', () => {
    queryClient.setQueryData(HOME, [makeTransaction({ id: 'old' })]);
    seedAccounts(['acc-1', { UZS: 100_000 }], ['acc-2', { UZS: 70_000 }]);

    const undoGroup = insertOperation(queryClient, USER_ID, makeGroup().first);
    const undoNext = insertOperation(queryClient, USER_ID, makeTransaction({ id: 'next' }));
    undoGroup();

    expect(recent()).toEqual(['next', 'old']);
    expect(balances()).toEqual([{ UZS: 75_000 }, { UZS: 70_000 }]);

    undoNext();
    expect(recent()).toEqual(['old']);
    expect(balances()).toEqual([{ UZS: 100_000 }, { UZS: 70_000 }]);
  });

  it('ответ уже летящей загрузки правку не затирает', async () => {
    queryClient.setQueryData(HOME, []);
    let respond: ((rows: Transaction[]) => void) | undefined;
    const inFlight = queryClient
      .fetchQuery({
        queryKey: HOME,
        queryFn: () => new Promise<Transaction[]>((resolve) => (respond = resolve)),
        staleTime: 0,
      })
      .catch(() => undefined);
    await vi.waitFor(() => expect(respond).toBeDefined());

    insertOperation(queryClient, USER_ID, makeTransaction());
    respond!([]);
    await inFlight;

    expect(recent()).toEqual(['tx-1']);
  });

  it('перезапрос успел раньше отката — остаток сервера не трогаем', () => {
    queryClient.setQueryData(HOME, []);
    seedAccounts(['acc-1', { UZS: 100_000 }]);
    const undo = insertOperation(queryClient, USER_ID, makeTransaction());

    queryClient.setQueryData(HOME, [makeTransaction({ id: 'neighbour' })]);
    seedAccounts(['acc-1', { UZS: 93_000 }]);
    undo();

    expect(balances()).toEqual([{ UZS: 93_000 }]);
  });
});

// ── Итог выборки на время отложенного удаления ──────────────────────────────

function makeSummary(overrides: Partial<TransactionsSummary> = {}): TransactionsSummary {
  return {
    count: 10,
    eligible_count: 9,
    locked_count: 1,
    totals: [{ currency: 'UZS', amount: -250000 }],
    as_of: '2025-06-01T12:00:00.000Z',
    ...overrides,
  };
}

const summaryKey = (filters?: Parameters<typeof transactionQueryKeys.summary>[1]) =>
  transactionQueryKeys.summary(USER_ID, filters);

describe('transactionCache: summary', () => {
  beforeEach(() => {
    queryClient.clear();
  });

  const TAXI = { category_ids: ['taxi'] };

  it('shrinkSummaryCaches lowers only the summary of the given filter', () => {
    queryClient.setQueryData(summaryKey(TAXI), makeSummary());

    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 3);

    expect(queryClient.getQueryData<TransactionsSummary>(summaryKey(TAXI))).toMatchObject({
      count: 7,
      eligible_count: 6,
      locked_count: 1,
    });
    expect(queryClient.getQueryState(summaryKey(TAXI))?.isInvalidated).toBe(false);
  });

  it('invalidates summaries of other filters instead of guessing their numbers', () => {
    const other = makeSummary({ count: 4, eligible_count: 4, locked_count: 0 });
    queryClient.setQueryData(summaryKey(TAXI), makeSummary());
    queryClient.setQueryData(summaryKey({ type: 'expense' }), other);
    queryClient.setQueryData(summaryKey(), other);

    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 3);

    for (const key of [summaryKey({ type: 'expense' }), summaryKey()]) {
      expect(queryClient.getQueryData(key)).toEqual(other);
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it('does not touch another user', () => {
    const foreign = transactionQueryKeys.summary('user-2', TAXI);
    queryClient.setQueryData(foreign, makeSummary());

    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 3);

    expect(queryClient.getQueryData(foreign)).toEqual(makeSummary());
    expect(queryClient.getQueryState(foreign)?.isInvalidated).toBe(false);
  });

  it('keeps totals while rows remain, because the removed sum is unknown on the client', () => {
    queryClient.setQueryData(summaryKey(TAXI), makeSummary());

    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 3);

    expect(queryClient.getQueryData<TransactionsSummary>(summaryKey(TAXI))?.totals).toEqual([
      { currency: 'UZS', amount: -250000 },
    ]);
  });

  it('clamps at zero and clears totals once nothing is left', () => {
    queryClient.setQueryData(
      summaryKey(TAXI),
      makeSummary({ count: 5, eligible_count: 4, locked_count: 1 }),
    );

    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 50);

    expect(queryClient.getQueryData<TransactionsSummary>(summaryKey(TAXI))).toMatchObject({
      count: 0,
      eligible_count: 0,
      totals: [],
    });
  });

  it('leaves a never-loaded summary alone', () => {
    shrinkSummaryCaches(queryClient, USER_ID, TAXI, 3);

    expect(queryClient.getQueryData(summaryKey(TAXI))).toBeUndefined();
  });

  it('snapshot includes summary entries, so restore brings the old numbers back', () => {
    queryClient.setQueryData(summaryKey(), makeSummary());
    const snapshot = snapshotTransactionCaches(queryClient, USER_ID);

    shrinkSummaryCaches(queryClient, USER_ID, {}, 10);
    restoreTransactionCaches(queryClient, snapshot);

    expect(queryClient.getQueryData<TransactionsSummary>(summaryKey())).toEqual(makeSummary());
  });
});

describe('transactionCache: cachedFilterRows', () => {
  beforeEach(() => {
    queryClient.clear();
  });

  const page = (rows: Transaction[]) => ({
    pages: [{ data: rows, nextCursor: null, hasMore: false }],
    pageParams: [undefined],
  });

  it('returns rows loaded under exactly this filter, across pages', () => {
    const filter = { category_ids: ['taxi'] };
    queryClient.setQueryData(transactionQueryKeys.infinite(USER_ID, filter), {
      pages: [
        { data: [makeTransaction({ id: 'a' })], nextCursor: null, hasMore: true },
        { data: [makeTransaction({ id: 'b' })], nextCursor: null, hasMore: false },
      ],
      pageParams: [undefined, undefined],
    });
    queryClient.setQueryData(
      transactionQueryKeys.infinite(USER_ID, {}),
      page([makeTransaction({ id: 'other' })]),
    );

    expect(cachedFilterRows(queryClient, USER_ID, filter).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('is empty while the filter has not loaded yet', () => {
    expect(cachedFilterRows(queryClient, USER_ID, { search: 'такси' })).toEqual([]);
  });
});
