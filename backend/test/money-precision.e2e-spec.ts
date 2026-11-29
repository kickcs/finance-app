import {
  setupHistoryTestContext,
  seedBalance,
  type HistoryTestContext,
} from './helpers/history-test-db';

/** Код длиннее трёх символов — не фиат: так в полях валюты записывается криптовалюта (ADR 0004). */
const CRYPTO = 'BITCOIN';
const DATE = '2026-10-15T12:00:00.000Z';

interface BalanceRow {
  currency: string;
  balance: number;
}

interface TransactionRow {
  id: string;
  amount: number;
  currency: string;
  toAmount: number | null;
}

describe('Точность денег: 8 знаков в хранении, округление по валюте', () => {
  let ctx: HistoryTestContext;

  beforeEach(async () => {
    ctx = await setupHistoryTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const createTransaction = async (body: Record<string, unknown>): Promise<TransactionRow> => {
    const res = await ctx.post('/transactions', {
      accountId: ctx.accountId,
      date: DATE,
      ...body,
    });
    expect(res.status).toBe(201);
    return res.body as TransactionRow;
  };

  /** Операция, перечитанная из базы: проверяет, что знаки пережили колонку, а не только ответ. */
  const readTransaction = async (id: string): Promise<TransactionRow> => {
    const res = await ctx.get(`/transactions/${id}`);
    expect(res.status).toBe(200);
    return res.body as TransactionRow;
  };

  const balanceOf = async (accountId: string, currency: string): Promise<number | undefined> => {
    const res = await ctx.get(`/account-balances/by-account/${accountId}`);
    expect(res.status).toBe(200);
    return (res.body as BalanceRow[]).find((row) => row.currency === currency)?.balance;
  };

  it('сумма с 8 знаками в криптовалюте проходит насквозь: доход, расход, остаток', async () => {
    const income = await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 0.12345678,
      currency: CRYPTO,
    });
    const expense = await createTransaction({
      categoryId: 'groceries',
      type: 'expense',
      amount: 0.00000001,
      currency: CRYPTO,
    });

    expect((await readTransaction(income.id)).amount).toBe(0.12345678);
    expect((await readTransaction(expense.id)).amount).toBe(0.00000001);
    expect(await balanceOf(ctx.accountId, CRYPTO)).toBe(0.12345677);
  });

  it('перевод в криптовалюте хранит 8 знаков у списания и у зачисления', async () => {
    await seedBalance(ctx, ctx.accountId, CRYPTO, 1);

    const transfer = await createTransaction({
      categoryId: 'transfer',
      type: 'transfer',
      amount: 0.01,
      currency: CRYPTO,
      toAccountId: ctx.secondAccountId,
      toAmount: 0.0099,
      toCurrency: CRYPTO,
    });

    expect((await readTransaction(transfer.id)).toAmount).toBe(0.0099);
    expect(await balanceOf(ctx.accountId, CRYPTO)).toBe(0.99);
    expect(await balanceOf(ctx.secondAccountId, CRYPTO)).toBe(0.0099);
  });

  it('у криптовалюты лишние знаки после восьмого округляются', async () => {
    const income = await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 0.123456789,
      currency: CRYPTO,
    });

    expect((await readTransaction(income.id)).amount).toBe(0.12345679);
  });

  it('корректировка остатка криптовалюты не теряет долей меньше копейки', async () => {
    const res = await ctx.post('/transactions/adjust-balance', {
      accountId: ctx.accountId,
      targetBalance: 0.005,
      currency: CRYPTO,
      date: DATE,
    });

    expect(res.status).toBe(201);
    expect(await balanceOf(ctx.accountId, CRYPTO)).toBe(0.005);
  });

  it('фиат округляется по точности своей валюты', async () => {
    const usd = await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 10.129,
      currency: 'USD',
    });
    // У иены нет дробной части (ISO 4217)
    const jpy = await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 1234.56,
      currency: 'JPY',
    });
    // Банк присылает суммы в сумах с тийинами, они сохраняются
    const uzs = await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 1000.567,
      currency: 'UZS',
    });

    expect((await readTransaction(usd.id)).amount).toBe(10.13);
    expect((await readTransaction(jpy.id)).amount).toBe(1235);
    expect((await readTransaction(uzs.id)).amount).toBe(1000.57);
    expect(await balanceOf(ctx.accountId, 'USD')).toBe(10.13);
    expect(await balanceOf(ctx.accountId, 'JPY')).toBe(1235);
    expect(await balanceOf(ctx.accountId, 'UZS')).toBe(1000.57);
  });

  it('прямая запись остатка округляет фиат по валюте, а криптовалюту хранит с 8 знаками', async () => {
    const upsert = (currency: string, balance: number) =>
      ctx.post('/account-balances/upsert', { accountId: ctx.accountId, currency, balance });

    expect((await upsert('USD', 10.129)).status).toBe(201);
    expect((await upsert(CRYPTO, 0.12345678)).status).toBe(201);

    expect(await balanceOf(ctx.accountId, 'USD')).toBe(10.13);
    expect(await balanceOf(ctx.accountId, CRYPTO)).toBe(0.12345678);
  });

  it('целая часть остатка вмещает столько же цифр, сколько до перехода на 8 знаков', async () => {
    await seedBalance(ctx, ctx.accountId, 'UZS', 9_000_000_000_000);

    await createTransaction({
      categoryId: 'salary',
      type: 'income',
      amount: 0.25,
      currency: 'UZS',
    });

    expect(await balanceOf(ctx.accountId, 'UZS')).toBe(9_000_000_000_000.25);
  });
});
