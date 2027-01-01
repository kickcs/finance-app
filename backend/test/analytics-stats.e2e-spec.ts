import {
  setupAnalyticsTestContext,
  seedExpense,
  seedDebt,
  seedDebtReturn,
  seedExtraAccount,
  type AnalyticsTestContext,
} from './helpers/analytics-test-db';
import {
  addCryptoCurrency,
  addStablecoinCurrency,
  setCryptoRate,
  setupCryptoTestContext,
  type CryptoTestContext,
} from './helpers/crypto-test-db';
import {
  EXCHANGE_RATE_CACHE,
  type IExchangeRateCache,
} from '../src/modules/exchange/application/services/exchange-rate-cache.service';
import { UNRETURNED_DEBT_CATEGORY_ID } from '../src/modules/accounting/domain/constants/default-categories';

const RANGE_START = new Date('2026-04-01T00:00:00Z');
const RANGE_END = new Date('2026-04-30T23:59:59Z');
const IN_RANGE = new Date('2026-04-15T12:00:00Z');

describe('PeriodTotals.byCategory — debt-offset for regular expenses', () => {
  let ctx: AnalyticsTestContext;

  beforeEach(async () => {
    ctx = await setupAnalyticsTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  it('subtracts debt returns from totalExpense when source is a regular expense (split scenario)', async () => {
    const sourceTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE,
    });

    const debt1 = await seedDebt({
      ctx,
      totalAmount: 35000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
    });
    const debt2 = await seedDebt({
      ctx,
      totalAmount: 35000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
    });

    await seedDebtReturn({ ctx, amount: 35000, date: IN_RANGE, debtId: debt1 });
    await seedDebtReturn({ ctx, amount: 35000, date: IN_RANGE, debtId: debt2 });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    expect(stats.totalExpense).toBe(30000);
    expect(stats.expenseByCurrency.UZS).toBe(30000);
    const groceries = stats.categoryBreakdown.find((c) => c.categoryId === 'groceries');
    expect(groceries?.amount).toBe(30000);
  });

  it('subtracts only the partially-returned amount from totalExpense', async () => {
    const sourceTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE,
    });

    const debt = await seedDebt({
      ctx,
      totalAmount: 70000,
      remainingAmount: 40000,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
    });

    await seedDebtReturn({ ctx, amount: 30000, date: IN_RANGE, debtId: debt });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    expect(stats.totalExpense).toBe(70000);
    expect(stats.expenseByCurrency.UZS).toBe(70000);
  });

  it('caps offset at source expense amount — never returns negative totalExpense', async () => {
    const sourceTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'groceries',
      date: IN_RANGE,
    });

    const debt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
    });

    // Return is bigger than the source expense (could happen via combining returns
    // from debts with different sources)
    await seedDebtReturn({ ctx, amount: 80000, date: IN_RANGE, debtId: debt });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    expect(stats.totalExpense).toBe(0);
    expect(stats.expenseByCurrency.UZS).toBeUndefined();
    const groceries = stats.categoryBreakdown.find((c) => c.categoryId === 'groceries');
    expect(groceries).toBeUndefined();
  });

  it('does not double-offset direct debt_given transactions', async () => {
    // Direct debt: source_transaction_id points to a debt_given expense, not a regular one
    const debtGivenTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
    });

    const debt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: debtGivenTxId,
      isClosed: true,
    });

    await seedDebtReturn({ ctx, amount: 50000, date: IN_RANGE, debtId: debt });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    // Should be 0 (debtGiven 50k - returnsToMe 50k), not -50k (would happen on double-offset)
    expect(stats.totalExpense).toBe(0);
    expect(stats.expenseByCurrency.UZS).toBeUndefined();
  });

  it('offsets per-currency without bleeding into other currencies', async () => {
    const usdSrc = await seedExpense({
      ctx,
      amount: 100,
      categoryId: 'groceries',
      date: IN_RANGE,
      currency: 'USD',
    });
    await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE,
      currency: 'UZS',
    });

    const usdDebt = await seedDebt({
      ctx,
      totalAmount: 30,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: usdSrc,
      isClosed: true,
      currency: 'USD',
    });
    await seedDebtReturn({
      ctx,
      amount: 30,
      date: IN_RANGE,
      debtId: usdDebt,
      currency: 'USD',
    });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    expect(stats.expenseByCurrency.USD).toBe(70);
    expect(stats.expenseByCurrency.UZS).toBe(100000);
    expect(stats.totalExpense).toBe(100070); // 70 USD + 100000 UZS — both in scalar total
  });

  it('respects accountIds filter on offsets', async () => {
    const accountB = await seedExtraAccount({ ctx });

    const sourceTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE,
      accountId: ctx.accountId,
    });

    const debt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
      accountId: accountB,
    });
    await seedDebtReturn({
      ctx,
      amount: 50000,
      date: IN_RANGE,
      debtId: debt,
      accountId: accountB,
    });

    // Filtering by account A: the return on account B must not offset A's expense.
    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
      accountIds: [ctx.accountId],
    });

    expect(stats.totalExpense).toBe(100000);
    expect(stats.expenseByCurrency.UZS).toBe(100000);
  });

  it('a return dated after the period still reduces the expense it pays back', async () => {
    const sourceTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE, // April
    });

    const debt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
    });

    // Возврат в мае уменьшает апрельскую трату: он относится к дню самой траты.
    await seedDebtReturn({
      ctx,
      amount: 50000,
      date: new Date('2026-05-15T12:00:00Z'),
      debtId: debt,
    });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    expect(stats.totalExpense).toBe(50000);
    expect(stats.expenseByCurrency.UZS).toBe(50000);
  });

  it('split returns do not shrink the unreturned-debts bucket', async () => {
    // Split scenario: groceries 100k, friend owes 35k and returns it in-period.
    // The return offsets the groceries category — and must NOT also be
    // subtracted from the unreturned-debts bucket (double-count).
    const sourceTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'groceries',
      date: IN_RANGE,
    });
    const splitDebt = await seedDebt({
      ctx,
      totalAmount: 35000,
      remainingAmount: 0,
      debtType: 'given',
      sourceTransactionId: sourceTxId,
      isClosed: true,
    });
    await seedDebtReturn({ ctx, amount: 35000, date: IN_RANGE, debtId: splitDebt });

    // Pure loan in the same period: debt_given 50k, nothing returned yet
    const loanTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
      isDebtRelated: true,
    });
    await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 50000,
      debtType: 'given',
      sourceTransactionId: loanTxId,
    });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    const groceries = stats.categoryBreakdown.find((c) => c.categoryId === 'groceries');
    expect(groceries?.amount).toBe(65000); // 100k − 35k split return

    const bucket = stats.categoryBreakdown.find(
      (c) => c.categoryId === UNRETURNED_DEBT_CATEGORY_ID,
    );
    expect(bucket?.amount).toBe(50000); // untouched by the split return

    expect(stats.totalExpense).toBe(115000); // 65k + 50k
  });

  it('subtracts pure-loan returns (and only them) from the unreturned-debts bucket', async () => {
    // Loan 50k given in-period, 20k of it returned in-period
    const loanTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
      isDebtRelated: true,
    });
    const loanDebt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 30000,
      debtType: 'given',
      sourceTransactionId: loanTxId,
    });
    await seedDebtReturn({ ctx, amount: 20000, date: IN_RANGE, debtId: loanDebt });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    const bucket = stats.categoryBreakdown.find(
      (c) => c.categoryId === UNRETURNED_DEBT_CATEGORY_ID,
    );
    expect(bucket?.amount).toBe(30000); // 50k given − 20k loan return
    expect(stats.totalExpense).toBe(30000);
  });

  it('subtracts pure-loan returns dated AFTER the period from the bucket of the giving period', async () => {
    // Loan 50k given in April, 20k returned in May. The bucket shows the
    // actual outstanding balance of loans GIVEN in April — the May return
    // still shrinks it (custom financial months make this a common case:
    // debt given on the 6th, returned right after the period flips).
    const loanTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
      isDebtRelated: true,
    });
    const loanDebt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 30000,
      debtType: 'given',
      sourceTransactionId: loanTxId,
    });
    await seedDebtReturn({
      ctx,
      amount: 20000,
      date: new Date('2026-05-15T12:00:00Z'),
      debtId: loanDebt,
    });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    const bucket = stats.categoryBreakdown.find(
      (c) => c.categoryId === UNRETURNED_DEBT_CATEGORY_ID,
    );
    expect(bucket?.amount).toBe(30000); // 50k given in April − 20k returned in May
    expect(stats.totalExpense).toBe(30000);
  });

  it('does not shrink the bucket with in-period returns of loans given BEFORE the period', async () => {
    // Loan A: 50k given in April, nothing returned — bucket must show 50k.
    // Loan B: given in March, 20k returned in April. That return belongs to
    // March's bucket, not April's — it must not eat into loan A.
    const loanATxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
      isDebtRelated: true,
    });
    await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 50000,
      debtType: 'given',
      sourceTransactionId: loanATxId,
    });

    const loanBTxId = await seedExpense({
      ctx,
      amount: 100000,
      categoryId: 'debt_given',
      date: new Date('2026-03-10T12:00:00Z'),
      isDebtRelated: true,
    });
    const loanBDebt = await seedDebt({
      ctx,
      totalAmount: 100000,
      remainingAmount: 80000,
      debtType: 'given',
      sourceTransactionId: loanBTxId,
    });
    await seedDebtReturn({ ctx, amount: 20000, date: IN_RANGE, debtId: loanBDebt });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    const bucket = stats.categoryBreakdown.find(
      (c) => c.categoryId === UNRETURNED_DEBT_CATEGORY_ID,
    );
    expect(bucket?.amount).toBe(50000); // loan A only — loan B was given in March
    expect(stats.totalExpense).toBe(50000);
  });

  it('resolves the loan-given transaction via transaction_id (non-split production shape)', async () => {
    // Plain "give a loan" flow links the debt via transaction_id, NOT
    // source_transaction_id (that one is the split-expense shape). This locks
    // in the COALESCE(source_transaction_id, transaction_id) fallback branch.
    const loanTxId = await seedExpense({
      ctx,
      amount: 50000,
      categoryId: 'debt_given',
      date: IN_RANGE,
      isDebtRelated: true,
    });
    const loanDebt = await seedDebt({
      ctx,
      totalAmount: 50000,
      remainingAmount: 30000,
      debtType: 'given',
      transactionId: loanTxId,
    });
    await seedDebtReturn({
      ctx,
      amount: 20000,
      date: new Date('2026-05-15T12:00:00Z'),
      debtId: loanDebt,
    });

    const stats = await ctx.totals.byCategory(ctx.userId, {
      startDate: RANGE_START,
      endDate: RANGE_END,
    });

    const bucket = stats.categoryBreakdown.find(
      (c) => c.categoryId === UNRETURNED_DEBT_CATEGORY_ID,
    );
    expect(bucket?.amount).toBe(30000); // 50k given − 20k returned in May
    expect(stats.totalExpense).toBe(30000);
  });
});

interface AnalyticsBody {
  totalExpense: number;
  totalIncome: number;
  incomeByCurrency: Record<string, number>;
  expenseByCurrency: Record<string, number>;
  categoryBreakdown: Array<{
    categoryId: string;
    type: string;
    amount: number;
    amountByCurrency: Record<string, number>;
  }>;
  isIncomplete: boolean;
}

interface DailyEntryBody {
  date: string;
  expenseByCurrency: Record<string, number>;
  isIncomplete: boolean;
}

interface BudgetBody {
  spent: number;
  isIncomplete: boolean;
}

describe('Аналитика и бюджеты: операции в криптовалюте по снимку в USD', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const record = async (body: Record<string, unknown>) => {
    const res = await ctx.post('/transactions', {
      accountId: ctx.accountId,
      date: IN_RANGE.toISOString(),
      ...body,
    });
    expect(res.status).toBe(201);
  };

  const expense = (amount: number, currency: string, categoryId = 'groceries', date?: Date) =>
    record({
      type: 'expense',
      categoryId,
      amount,
      currency,
      ...(date && { date: date.toISOString() }),
    });

  const analytics = async (): Promise<AnalyticsBody> => {
    const res = await ctx.get(
      '/transactions/stats/analytics?startDate=2026-04-01&endDate=2026-04-30',
    );
    expect(res.status).toBe(200);
    return res.body as AnalyticsBody;
  };

  const category = (stats: AnalyticsBody, categoryId: string) =>
    stats.categoryBreakdown.find((c) => c.categoryId === categoryId);

  it('трата в криптовалюте считается по снимку и не меняется при смене курса', async () => {
    const btc = await addCryptoCurrency(ctx, 'bitcoin', 90_000);
    await expense(0.001, btc);
    await record({ type: 'income', categoryId: 'salary', amount: 0.01, currency: btc });

    await setCryptoRate(ctx, btc, 120_000);
    const stats = await analytics();

    expect(stats.expenseByCurrency).toEqual({ USD: 90 });
    expect(stats.incomeByCurrency).toEqual({ USD: 900 });
    expect(stats.totalExpense).toBe(90);
    expect(category(stats, 'groceries')).toMatchObject({
      amount: 90,
      amountByCurrency: { USD: 90 },
    });
    expect(stats.isIncomplete).toBe(false);
  });

  it('трата в стейблкоине считается долларами', async () => {
    const usdt = await addStablecoinCurrency(ctx, 'tether');
    await expense(25.5, usdt);

    expect((await analytics()).expenseByCurrency).toEqual({ USD: 25.5 });
  });

  it('сумма без снимка и без курса исключена из итога, ответ помечен неполным', async () => {
    const pepe = await addCryptoCurrency(ctx, 'pepe');
    await expense(1_000_000, pepe);
    await expense(50_000, 'UZS');
    await expense(500, pepe, 'transport');

    const stats = await analytics();

    expect(stats.expenseByCurrency).toEqual({ UZS: 50_000 });
    expect(stats.totalExpense).toBe(50_000);
    expect(category(stats, 'groceries')).toMatchObject({ amountByCurrency: { UZS: 50_000 } });
    expect(category(stats, 'transport')).toBeUndefined();
    expect(stats.isIncomplete).toBe(true);
  });

  it('операция без снимка, но с курсом, считается по текущему курсу', async () => {
    const btc = await addCryptoCurrency(ctx, 'bitcoin', 90_000);
    // Запись из времени до снимков: в базе её стоимости в USD нет.
    await ctx.dataSource.query(
      `INSERT INTO transactions (id, user_id, account_id, category_id, amount, currency, type, date)
       VALUES (gen_random_uuid(), $1, $2, 'groceries', 0.002, $3, 'expense', $4)`,
      [ctx.userId, ctx.accountId, btc, IN_RANGE],
    );

    const stats = await analytics();

    expect(stats.expenseByCurrency).toEqual({ USD: 180 });
    expect(stats.isIncomplete).toBe(false);
  });

  it('фиатные суммы остаются в своих валютах, ответ полный', async () => {
    await expense(50_000, 'UZS');
    await expense(12.5, 'USD', 'transport');

    const stats = await analytics();

    expect(stats.expenseByCurrency).toEqual({ UZS: 50_000, USD: 12.5 });
    expect(category(stats, 'groceries')).toMatchObject({ amountByCurrency: { UZS: 50_000 } });
    expect(stats.isIncomplete).toBe(false);
  });

  it('ряд по дням тоже считает криптовалюту по снимку', async () => {
    const btc = await addCryptoCurrency(ctx, 'bitcoin', 90_000);
    const pepe = await addCryptoCurrency(ctx, 'pepe');
    await expense(0.001, btc);
    await expense(10, pepe);
    await setCryptoRate(ctx, btc, 120_000);

    const res = await ctx.get('/transactions/stats/daily?startDate=2026-04-15&endDate=2026-04-15');
    expect(res.status).toBe(200);
    const [day] = res.body as DailyEntryBody[];

    expect(day.expenseByCurrency).toEqual({ USD: 90 });
    expect(day.isIncomplete).toBe(true);
  });

  it('итоги месяца главной считают криптовалюту так же', async () => {
    const btc = await addCryptoCurrency(ctx, 'bitcoin', 90_000);
    const pepe = await addCryptoCurrency(ctx, 'pepe');
    await expense(0.001, btc);
    await expense(10, pepe);
    await setCryptoRate(ctx, btc, 120_000);

    const res = await ctx.get('/transactions/stats/monthly?year=2026&month=4');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      totalExpense: 90,
      expenseByCurrency: { USD: 90 },
      isIncomplete: true,
    });
  });

  describe('бюджет', () => {
    const currentBudget = async (): Promise<BudgetBody> => {
      const res = await ctx.get('/budgets/current');
      expect(res.status).toBe(200);
      return res.body as BudgetBody;
    };

    beforeEach(async () => {
      await ctx.dataSource.query(`UPDATE profiles SET currency = 'USD' WHERE id = $1`, [
        ctx.userId,
      ]);
      expect((await ctx.put('/budgets/default', { amount: 1000 })).status).toBe(200);
    });

    it('трата в криптовалюте входит в бюджет по снимку и не меняется при смене курса', async () => {
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 90_000);
      await expense(0.001, btc, 'groceries', new Date());
      await setCryptoRate(ctx, btc, 120_000);

      expect(await currentBudget()).toMatchObject({ spent: 90, isIncomplete: false });
    });

    it('криптовалюта без снимка и без курса не входит в бюджет по курсу 1', async () => {
      const pepe = await addCryptoCurrency(ctx, 'pepe');
      await expense(500, pepe, 'groceries', new Date());
      await expense(40, 'USD', 'groceries', new Date());

      expect(await currentBudget()).toMatchObject({ spent: 40, isIncomplete: true });
    });

    it('фиат без курса не входит в бюджет и историю, итог помечен неполным', async () => {
      const rates = ctx.app.get<IExchangeRateCache>(EXCHANGE_RATE_CACHE);
      const resolve = jest.spyOn(rates, 'resolve').mockImplementation(() => null);
      await expense(100_000, 'UZS', 'groceries', new Date());
      await expense(40, 'USD', 'groceries', new Date());

      expect(await currentBudget()).toMatchObject({ spent: 40, isIncomplete: true });
      const history = await ctx.get('/budgets/history?months=1');
      expect((history.body as { items: BudgetBody[] }).items).toMatchObject([
        { spent: 40, percentage: 4, isIncomplete: true },
      ]);
      resolve.mockRestore();
    });
  });
});
