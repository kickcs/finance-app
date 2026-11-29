import {
  addCryptoCurrency,
  addStablecoinCurrency,
  setCryptoRate,
  setupCryptoTestContext,
  type CryptoTestContext,
} from './helpers/crypto-test-db';

const DATE = '2026-11-20T12:00:00.000Z';

interface TransactionBody {
  id: string;
  amount: number;
  currency: string;
  toAmount: number | null;
  toCurrency: string | null;
  usdValue: number | null;
}

describe('Операции в криптовалюте: снимок в USD, конвертация, комиссия', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const addCrypto = (name: string, usdPrice?: number) => addCryptoCurrency(ctx, name, usdPrice);
  const addStablecoin = (id: string) => addStablecoinCurrency(ctx, id);
  const setRate = (code: string, usdPrice: number) => setCryptoRate(ctx, code, usdPrice);

  const create = (body: Record<string, unknown>) =>
    ctx.post('/transactions', { accountId: ctx.accountId, date: DATE, ...body });

  const createOk = async (body: Record<string, unknown>): Promise<TransactionBody> => {
    const res = await create(body);
    expect(res.status).toBe(201);
    return res.body as TransactionBody;
  };

  const update = async (id: string, body: Record<string, unknown>): Promise<TransactionBody> => {
    const res = await ctx.patch(`/transactions/${id}`, body);
    expect(res.status).toBe(200);
    return res.body as TransactionBody;
  };

  const read = async (id: string): Promise<TransactionBody> => {
    const res = await ctx.get(`/transactions/${id}`);
    expect(res.status).toBe(200);
    return res.body as TransactionBody;
  };

  describe('снимок стоимости в USD', () => {
    it('расход в криптовалюте получает снимок по курсу на момент записи', async () => {
      const btc = await addCrypto('bitcoin', 90_000);

      const expense = await createOk({
        type: 'expense',
        categoryId: 'groceries',
        amount: 0.001,
        currency: btc,
      });

      expect(expense.usdValue).toBe(90);
      expect((await read(expense.id)).usdValue).toBe(90);
    });

    it('конвертация со стейблкоином на одной стороне: снимок равен сумме стейблкоина', async () => {
      const usdt = await addStablecoin('tether');
      const btc = await addCrypto('bitcoin', 90_000);

      const buy = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1000,
        currency: usdt,
        toAccountId: ctx.accountId,
        toAmount: 0.0105,
        toCurrency: btc,
      });
      const sell = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 0.005,
        currency: btc,
        toAccountId: ctx.accountId,
        toAmount: 512.34,
        toCurrency: usdt,
      });

      expect((await read(buy.id)).usdValue).toBe(1000);
      expect((await read(sell.id)).usdValue).toBe(512.34);
    });

    it('пополнение биржи из сумов в USDT: снимок равен полученным USDT', async () => {
      const usdt = await addStablecoin('tether');
      const exchange = await ctx.post('/accounts', {
        name: 'Bybit',
        icon: 'wallet',
        color: '#000000',
        type: 'basic',
        balances: [{ currency: usdt, balance: 0 }],
      });
      expect(exchange.status).toBe(201);

      const topUp = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1_300_000,
        currency: 'UZS',
        toAccountId: (exchange.body as { id: string }).id,
        toAmount: 100,
        toCurrency: usdt,
      });

      expect((await read(topUp.id)).usdValue).toBe(100);
    });

    it('конвертация между двумя криптовалютами оценивается по курсу списанной', async () => {
      const btc = await addCrypto('bitcoin', 90_000);
      const eth = await addCrypto('ethereum', 3_000);

      const swap = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 0.01,
        currency: btc,
        toAccountId: ctx.accountId,
        toAmount: 0.29,
        toCurrency: eth,
      });

      expect((await read(swap.id)).usdValue).toBe(900);
    });

    it('без курса у обеих сторон снимка нет', async () => {
      const pepe = await addCrypto('pepe');

      const expense = await createOk({
        type: 'expense',
        categoryId: 'groceries',
        amount: 1000,
        currency: pepe,
      });

      expect((await read(expense.id)).usdValue).toBeNull();
    });

    it('правка суммы пересчитывает снимок, правка описания его не трогает', async () => {
      const btc = await addCrypto('bitcoin', 90_000);
      const expense = await createOk({
        type: 'expense',
        categoryId: 'groceries',
        amount: 0.001,
        currency: btc,
      });
      await setRate(btc, 100_000);

      await update(expense.id, { description: 'кофе' });
      expect((await read(expense.id)).usdValue).toBe(90);

      await update(expense.id, { amount: 0.002 });
      expect((await read(expense.id)).usdValue).toBe(200);
    });

    it('правка конвертации со стейблкоином: снимок равен новой сумме стейблкоина', async () => {
      const usdt = await addStablecoin('tether');
      const btc = await addCrypto('bitcoin', 90_000);
      const buy = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1000,
        currency: usdt,
        toAccountId: ctx.accountId,
        toAmount: 0.0105,
        toCurrency: btc,
      });

      await update(buy.id, { amount: 1010 });

      expect((await read(buy.id)).usdValue).toBe(1010);
    });

    it('корректировка остатка в криптовалюте тоже получает снимок', async () => {
      const btc = await addCrypto('bitcoin', 90_000);

      const res = await ctx.post('/transactions/adjust-balance', {
        accountId: ctx.accountId,
        targetBalance: 0.5,
        currency: btc,
      });

      expect(res.status).toBe(201);
      expect((await read((res.body as TransactionBody).id)).usdValue).toBe(45_000);
    });

    it('у фиатной операции снимка нет', async () => {
      const expense = await createOk({
        type: 'expense',
        categoryId: 'groceries',
        amount: 50_000,
        currency: 'UZS',
      });

      expect((await read(expense.id)).usdValue).toBeNull();
    });

    it('импорт из файла записывает снимок так же, как ручной ввод', async () => {
      const btc = await addCrypto('bitcoin', 90_000);

      const res = await ctx.post('/import/transactions', {
        transactions: [
          {
            note: null,
            amount: -0.002,
            categoryName: 'Продукты',
            accountName: 'Binance',
            currency: btc,
            date: DATE,
          },
        ],
      });
      expect(res.status).toBe(200);

      const history = await ctx.get(`/transactions/by-account/${ctx.accountId}`);
      expect(history.body).toEqual([
        expect.objectContaining({ amount: 0.002, currency: btc, usdValue: 180 }),
      ]);
    });
  });

  describe('конвертация и комиссия', () => {
    /** Записи пользователя в базе: расход «комиссия» отдельной строкой виден только здесь. */
    const recordsOfUser = async (): Promise<Array<[string, number]>> => {
      const rows: Array<{ categoryId: string; amount: string }> = await ctx.dataSource.query(
        'SELECT category_id AS "categoryId", amount FROM transactions WHERE user_id = $1',
        [ctx.userId],
      );
      return rows.map((row): [string, number] => [row.categoryId, Number(row.amount)]).sort();
    };

    const balanceOf = async (accountId: string, currency: string): Promise<number | undefined> => {
      const res = await ctx.get(`/account-balances/by-account/${accountId}`);
      expect(res.status).toBe(200);
      return (res.body as Array<{ currency: string; balance: number }>).find(
        (row) => row.currency === currency,
      )?.balance;
    };

    const createAccount = async (name: string, currency: string): Promise<string> => {
      const res = await ctx.post('/accounts', {
        name,
        icon: 'wallet',
        color: '#000000',
        type: 'basic',
        balances: [{ currency, balance: 0 }],
      });
      expect(res.status).toBe(201);
      return (res.body as { id: string }).id;
    };

    it('конвертация внутри счёта без суммы зачисления отклоняется', async () => {
      const usdt = await addStablecoin('tether');
      const btc = await addCrypto('bitcoin', 90_000);

      const res = await create({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1000,
        currency: usdt,
        toAccountId: ctx.accountId,
        toCurrency: btc,
      });

      expect(res.status).toBe(400);
      expect(await recordsOfUser()).toEqual([]);
    });

    it('комиссия у конвертации с криптовалютой отклоняется', async () => {
      const usdt = await addStablecoin('tether');
      const btc = await addCrypto('bitcoin', 90_000);

      const res = await create({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1000,
        currency: usdt,
        toAccountId: ctx.accountId,
        toAmount: 0.0105,
        toCurrency: btc,
        feeAmount: 1,
      });

      expect(res.status).toBe(400);
      expect(await recordsOfUser()).toEqual([]);
    });

    it('комиссия у перевода из фиата в криптовалюту отклоняется', async () => {
      const usdt = await addStablecoin('tether');
      const exchange = await createAccount('Bybit', usdt);

      const res = await create({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 1_300_000,
        currency: 'UZS',
        toAccountId: exchange,
        toAmount: 100,
        toCurrency: usdt,
        feeAmount: 13_000,
      });

      expect(res.status).toBe(400);
      expect(await recordsOfUser()).toEqual([]);
    });

    it('перевод криптовалюты с зачислением меньше списания проходит без расхода «комиссия»', async () => {
      const btc = await addCrypto('bitcoin', 90_000);
      const cold = await createAccount('Холодный кошелёк', btc);

      const transfer = await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 0.01,
        currency: btc,
        toAccountId: cold,
        toAmount: 0.0099,
        toCurrency: btc,
      });

      expect(transfer).toMatchObject({ amount: 0.01, toAmount: 0.0099, toCurrency: btc });
      expect(await balanceOf(ctx.accountId, btc)).toBe(-0.01);
      expect(await balanceOf(cold, btc)).toBe(0.0099);
      expect(await recordsOfUser()).toEqual([['transfer', 0.01]]);
    });

    it('фиатный перевод с комиссией по-прежнему пишет расход «комиссия»', async () => {
      const card = await createAccount('Карта', 'UZS');

      await createOk({
        type: 'transfer',
        categoryId: 'transfer',
        amount: 100_000,
        currency: 'UZS',
        toAccountId: card,
        feeAmount: 1_000,
      });

      expect(await recordsOfUser()).toEqual([
        ['commission', 1_000],
        ['transfer', 100_000],
      ]);
      expect(await balanceOf(ctx.accountId, 'UZS')).toBe(-101_000);
    });
  });
});
