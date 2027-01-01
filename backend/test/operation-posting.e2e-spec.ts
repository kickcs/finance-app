import { addCryptoCurrency, setCryptoRate, setupCryptoTestContext } from './helpers/crypto-test-db';
import type { CryptoTestContext } from './helpers/crypto-test-db';

interface Row {
  type: string;
  usd_value: string | null;
  to_currency: string | null;
}

describe('Проводка: снимок USD и остатки одинаковы при любой правке', () => {
  let ctx: CryptoTestContext;
  let btc: string;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
    btc = await addCryptoCurrency(ctx, 'bitcoin', 80_000);
  }, 30_000);

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  /** Конвертация 1 000 000 UZS → 0.001 BTC, снимок 80 USD. */
  const convert = async (): Promise<string> => {
    const res = await ctx.post('/transactions', {
      accountId: ctx.accountId,
      toAccountId: ctx.accountId,
      type: 'transfer',
      categoryId: 'transfer',
      amount: 1_000_000,
      currency: 'UZS',
      toAmount: 0.001,
      toCurrency: btc,
      date: '2026-04-15T12:00:00.000Z',
    });
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  };
  const row = async (id: string): Promise<Row> => {
    const rows: Row[] = await ctx.dataSource.query(
      'SELECT type, usd_value, to_currency FROM transactions WHERE id = $1',
      [id],
    );
    return rows[0];
  };
  const balances = async (): Promise<Record<string, number>> => {
    const rows: { currency: string; balance: string }[] = await ctx.dataSource.query(
      'SELECT currency, balance FROM account_balances WHERE account_id = $1',
      [ctx.accountId],
    );
    return Object.fromEntries(rows.map((r) => [r.currency, Number(r.balance)]));
  };
  const bulkCategory = async (id: string) => {
    const res = await ctx.post('/transactions/bulk', {
      selection: { ids: [id] },
      action: { kind: 'category', categoryId: 'groceries' },
    });
    expect(res.status).toBe(200);
    return (res.body as { undoToken: string }).undoToken;
  };

  it('конвертация, ставшая расходом, теряет снимок и в массовой правке, и в одиночной', async () => {
    const [single, bulk] = [await convert(), await convert()];
    expect(Number((await row(single)).usd_value)).toBe(80);

    await ctx.patch(`/transactions/${single}`, { type: 'expense', categoryId: 'groceries' });
    await bulkCategory(bulk);

    const spent = { type: 'expense', usd_value: null, to_currency: null };
    expect(await row(single)).toEqual(spent);
    expect(await row(bulk)).toEqual(spent);
    expect(await balances()).toEqual({ UZS: -2_000_000, [btc]: 0 });
    const res = await ctx.get(
      '/transactions/stats/analytics?startDate=2026-04-01&endDate=2026-04-30',
    );
    expect((res.body as { expenseByCurrency: unknown }).expenseByCurrency).toEqual({
      UZS: 2_000_000,
    });
  });

  it('отмена массовой правки возвращает прежний снимок, а не курс на момент отмены', async () => {
    const id = await convert();
    const undoToken = await bulkCategory(id);
    await setCryptoRate(ctx, btc, 120_000);

    expect((await ctx.post('/transactions/bulk/undo', { undoToken })).status).toBe(200);

    const restored = await row(id);
    expect(restored).toMatchObject({ type: 'transfer', to_currency: btc });
    expect(Number(restored.usd_value)).toBe(80);
    expect(await balances()).toEqual({ UZS: -1_000_000, [btc]: 0.001 });
  });

  it('импорт файла двигает свой счёт и заводит новый вместе с категорией', async () => {
    const [{ name }]: { name: string }[] = await ctx.dataSource.query(
      'SELECT name FROM accounts WHERE id = $1',
      [ctx.accountId],
    );
    const line = { note: null, currency: 'UZS', date: '2026-04-15T12:00:00.000Z' };

    const res = await ctx.post('/import/transactions', {
      transactions: [
        { ...line, amount: -300, categoryName: 'Импорт', accountName: ` ${name.toUpperCase()} ` },
        { ...line, amount: 1000, categoryName: 'Импорт', accountName: 'Из файла' },
        { ...line, amount: -50, currency: 'USD', categoryName: 'Импорт', accountName: 'из файла' },
      ],
    });

    expect(res.body).toEqual({
      importedCount: 3,
      categoriesCreated: ['Импорт'],
      accountsCreated: ['Из файла'],
    });
    expect(await balances()).toMatchObject({ UZS: -300 });
    const created: { currency: string; balance: string }[] = await ctx.dataSource.query(
      `SELECT b.currency, b.balance FROM account_balances b JOIN accounts a ON a.id = b.account_id
       WHERE a.user_id = $1 AND a.name = 'Из файла' ORDER BY b.currency`,
      [ctx.userId],
    );
    expect(created.map((r) => [r.currency, Number(r.balance)])).toEqual([
      ['USD', -50],
      ['UZS', 1000],
    ]);
  });
});
