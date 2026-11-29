import { CommandBus } from '@nestjs/cqrs';
import { UpsertRateCommand } from '../src/modules/exchange/application/commands/upsert-rate/upsert-rate.command';
import {
  addCryptoCurrency,
  addStablecoinCurrency,
  setCryptoRate,
  setupCryptoTestContext,
  type CryptoTestContext,
} from './helpers/crypto-test-db';

const DAY_1 = '2026-11-01T12:00:00.000Z';
const DAY_2 = '2026-11-02T12:00:00.000Z';
const DAY_3 = '2026-11-03T12:00:00.000Z';
const DAY_4 = '2026-11-04T12:00:00.000Z';

interface PositionBody {
  code: string;
  symbol: string;
  isStablecoin: boolean;
  quantity: number;
  accounts: Array<{ accountId: string; accountName: string; quantity: number }>;
  averageUsdPrice: number | null;
  usdRate: number | null;
  usdChange24h: number | null;
  usdValue: number | null;
  usdCost: number | null;
  unrealizedUsdProfit: number | null;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number | null;
  share: number | null;
  rateUpdatedAt: string | null;
}

interface PortfolioBody {
  currency: string;
  totalUsdValue: number;
  totalValue: number | null;
  unrealizedUsdProfit: number;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number;
  isIncomplete: boolean;
  rateUpdatedAt: string | null;
  positions: PositionBody[];
}

describe('Портфель: расчёт из истории операций', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
    await ctx.dataSource.query(`UPDATE profiles SET currency = 'USD' WHERE id = $1`, [ctx.userId]);
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const addCrypto = (name: string, usdPrice?: number) => addCryptoCurrency(ctx, name, usdPrice);

  const openPosition = (body: Record<string, unknown>) =>
    ctx.post('/transactions/opening-position', { accountId: ctx.accountId, date: DAY_1, ...body });

  const openPositionOk = async (body: Record<string, unknown>) => {
    const res = await openPosition(body);
    expect(res.status).toBe(201);
    return res.body as { id: string; usdValue: number | null };
  };

  const portfolio = async (): Promise<PortfolioBody> => {
    const res = await ctx.get('/crypto/portfolio');
    expect(res.status).toBe(200);
    return res.body as PortfolioBody;
  };

  const positionOf = (body: PortfolioBody, code: string): PositionBody => {
    const position = body.positions.find((p) => p.code === code);
    if (!position) throw new Error(`В портфеле нет ${code}`);
    return position;
  };

  describe('начальная позиция', () => {
    it('с суммой: средняя цена от уплаченного, прибыль от текущего курса', async () => {
      const btc = await addCrypto('bitcoin', 90_000);

      await openPositionOk({ currency: btc, amount: 0.5, usdValue: 20_000 });

      const body = await portfolio();
      expect(positionOf(body, btc)).toMatchObject({
        isStablecoin: false,
        quantity: 0.5,
        accounts: [{ accountId: ctx.accountId, accountName: 'Binance', quantity: 0.5 }],
        averageUsdPrice: 40_000,
        usdRate: 90_000,
        usdChange24h: 1.5,
        usdValue: 45_000,
        usdCost: 20_000,
        unrealizedUsdProfit: 25_000,
        unrealizedProfitPercent: 125,
        realizedUsdProfit: 0,
        share: 1,
      });
      expect(body).toMatchObject({
        currency: 'USD',
        totalUsdValue: 45_000,
        totalValue: 45_000,
        unrealizedUsdProfit: 25_000,
        unrealizedProfitPercent: 125,
        realizedUsdProfit: 0,
        isIncomplete: false,
      });
      expect(positionOf(body, btc).rateUpdatedAt).toEqual(expect.any(String));
      expect(body.rateUpdatedAt).toBe(positionOf(body, btc).rateUpdatedAt);
    });

    it('без суммы: стоимость по курсу на день ввода, прибыль стартует с нуля', async () => {
      const eth = await addCrypto('ethereum', 3_000);

      const opening = await openPositionOk({ currency: eth, amount: 2 });
      expect(opening.usdValue).toBe(6_000);

      await setCryptoRate(ctx, eth, 3_300);
      expect(positionOf(await portfolio(), eth)).toMatchObject({
        averageUsdPrice: 3_000,
        usdCost: 6_000,
        usdValue: 6_600,
        unrealizedUsdProfit: 600,
        unrealizedProfitPercent: 10,
      });
    });
  });

  describe('скользящая средняя', () => {
    /** Конвертация внутри счёта — перевод на тот же счёт в другую валюту. */
    const convert = async (
      amount: number,
      currency: string,
      toAmount: number,
      toCurrency: string,
      date: string,
    ) => {
      const res = await ctx.post('/transactions', {
        type: 'transfer',
        categoryId: 'transfer',
        accountId: ctx.accountId,
        toAccountId: ctx.accountId,
        amount,
        currency,
        toAmount,
        toCurrency,
        date,
      });
      expect(res.status).toBe(201);
      return (res.body as { id: string }).id;
    };

    /** 10 000 USDT; две покупки BTC по 40 000 и 60 000, продажа 0.05 BTC за 3 000 USDT. */
    const tradeBitcoin = async () => {
      const usdt = await addStablecoinCurrency(ctx, 'tether');
      const btc = await addCrypto('bitcoin', 60_000);
      await openPositionOk({ currency: usdt, amount: 10_000 });
      const firstBuy = await convert(4_000, usdt, 0.1, btc, DAY_2);
      const secondBuy = await convert(6_000, usdt, 0.1, btc, DAY_3);
      await convert(0.05, btc, 3_000, usdt, DAY_4);
      return { usdt, btc, firstBuy, secondBuy };
    };

    it('конвертации туда и обратно: продажа по средней цене даёт реализованную прибыль', async () => {
      const { usdt, btc } = await tradeBitcoin();

      const body = await portfolio();

      expect(positionOf(body, btc)).toMatchObject({
        quantity: 0.15,
        averageUsdPrice: 50_000,
        usdCost: 7_500,
        usdValue: 9_000,
        unrealizedUsdProfit: 1_500,
        unrealizedProfitPercent: 20,
        realizedUsdProfit: 500,
      });
      expect(positionOf(body, usdt)).toMatchObject({
        isStablecoin: true,
        quantity: 3_000,
        usdValue: 2_999.4,
        averageUsdPrice: null,
        usdCost: null,
        unrealizedUsdProfit: null,
        unrealizedProfitPercent: null,
        realizedUsdProfit: null,
      });
      expect(body).toMatchObject({
        totalUsdValue: 11_999.4,
        unrealizedUsdProfit: 1_500,
        unrealizedProfitPercent: 20,
        realizedUsdProfit: 500,
        isIncomplete: false,
      });
      expect(body.positions.map((p) => p.code)).toEqual([btc, usdt]);
    });

    it('правка старой покупки пересчитывает среднюю цену и прибыль, удаление — тоже', async () => {
      const { btc, firstBuy, secondBuy } = await tradeBitcoin();

      expect((await ctx.patch(`/transactions/${firstBuy}`, { amount: 2_000 })).status).toBe(200);
      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.15,
        averageUsdPrice: 40_000,
        usdCost: 6_000,
        realizedUsdProfit: 1_000,
      });

      expect((await ctx.delete(`/transactions/${secondBuy}`)).status).toBe(204);
      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.05,
        averageUsdPrice: 20_000,
        usdCost: 1_000,
        realizedUsdProfit: 2_000,
      });
    });

    it('перевод между своими счетами: стоимость та же, комиссия сети поднимает среднюю', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      await openPositionOk({ currency: btc, amount: 0.1, usdValue: 5_000 });
      const coldWallet = await ctx.post('/accounts', {
        name: 'Холодный кошелёк',
        icon: 'wallet',
        color: '#000000',
        type: 'basic',
        balances: [{ currency: btc, balance: 0 }],
      });
      expect(coldWallet.status).toBe(201);
      const coldWalletId = (coldWallet.body as { id: string }).id;

      const transfer = await ctx.post('/transactions', {
        type: 'transfer',
        categoryId: 'transfer',
        accountId: ctx.accountId,
        toAccountId: coldWalletId,
        amount: 0.1,
        currency: btc,
        toAmount: 0.0999,
        toCurrency: btc,
        date: DAY_2,
      });
      expect(transfer.status).toBe(201);

      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.0999,
        accounts: [{ accountId: coldWalletId, accountName: 'Холодный кошелёк', quantity: 0.0999 }],
        averageUsdPrice: 50_050.05005005,
        usdCost: 5_000,
        usdValue: 5_994,
        unrealizedUsdProfit: 994,
        realizedUsdProfit: 0,
      });
    });

    it('расход в криптовалюте — выбытие: снимок минус стоимость по средней идёт в прибыль', async () => {
      const eth = await addCrypto('ethereum', 3_000);
      await openPositionOk({ currency: eth, amount: 1, usdValue: 2_000 });

      const expense = await ctx.post('/transactions', {
        type: 'expense',
        categoryId: 'groceries',
        accountId: ctx.accountId,
        amount: 0.25,
        currency: eth,
        date: DAY_2,
      });
      expect(expense.status).toBe(201);

      expect(positionOf(await portfolio(), eth)).toMatchObject({
        quantity: 0.75,
        averageUsdPrice: 2_000,
        usdCost: 1_500,
        usdValue: 2_250,
        unrealizedUsdProfit: 750,
        realizedUsdProfit: 250,
      });
    });
  });

  describe('итоги', () => {
    it('валюта без курса не входит в итог по курсу 1, итог помечен неполным', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      const pepe = await addCrypto('pepe');
      await openPositionOk({ currency: btc, amount: 0.1, usdValue: 5_000 });
      await openPositionOk({ currency: pepe, amount: 1_000_000, usdValue: 10 });

      const body = await portfolio();

      expect(positionOf(body, pepe)).toMatchObject({
        quantity: 1_000_000,
        usdRate: null,
        usdValue: null,
        averageUsdPrice: 0.00001,
        unrealizedUsdProfit: null,
        share: null,
        rateUpdatedAt: null,
      });
      expect(body).toMatchObject({
        totalUsdValue: 6_000,
        unrealizedUsdProfit: 1_000,
        unrealizedProfitPercent: 20,
        isIncomplete: true,
      });
      expect(positionOf(body, btc).share).toBe(1);
    });

    it('скрытый счёт входит в портфель', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      const vault = await ctx.post('/accounts', {
        name: 'Сейф',
        icon: 'wallet',
        color: '#000000',
        type: 'basic',
        balances: [{ currency: 'UZS', balance: 0 }],
      });
      expect(vault.status).toBe(201);
      const vaultId = (vault.body as { id: string }).id;
      const hide = await ctx.patch('/profiles/me', {
        dashboardSettings: { widgetOrder: [], hiddenWidgets: [], hiddenAccountIds: [vaultId] },
      });
      expect(hide.status).toBe(200);

      await openPositionOk({ currency: btc, amount: 0.3, usdValue: 15_000 });
      await openPositionOk({ currency: btc, amount: 0.2, usdValue: 10_000, accountId: vaultId });

      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.5,
        accounts: [
          { accountId: ctx.accountId, accountName: 'Binance', quantity: 0.3 },
          { accountId: vaultId, accountName: 'Сейф', quantity: 0.2 },
        ],
        averageUsdPrice: 50_000,
      });
    });

    it('итог в основной валюте пользователя по курсу USD к ней', async () => {
      // XTS — код ISO 4217 для тестов: курс не пересечётся с настоящими.
      await ctx.app.get(CommandBus).execute(new UpsertRateCommand('USD', 'XTS', 2.5));
      await ctx.dataSource.query(`UPDATE profiles SET currency = 'XTS' WHERE id = $1`, [
        ctx.userId,
      ]);
      const btc = await addCrypto('bitcoin', 60_000);
      await openPositionOk({ currency: btc, amount: 0.1 });

      try {
        expect(await portfolio()).toMatchObject({
          currency: 'XTS',
          totalUsdValue: 6_000,
          totalValue: 15_000,
        });
      } finally {
        await ctx.dataSource.query(
          `DELETE FROM exchange_rates WHERE base_currency = 'USD' AND target_currency = 'XTS'`,
        );
      }
    });

    it('баланс из формы создания счёта записывается начальной позицией по курсу на день ввода', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      const exchange = await ctx.post('/accounts', {
        name: 'Bybit',
        icon: 'wallet',
        color: '#000000',
        type: 'basic',
        balances: [
          { currency: btc, balance: 0.2 },
          { currency: 'USD', balance: 100 },
        ],
      });
      expect(exchange.status).toBe(201);
      const exchangeId = (exchange.body as { id: string }).id;

      await setCryptoRate(ctx, btc, 66_000);

      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.2,
        averageUsdPrice: 60_000,
        usdCost: 12_000,
        unrealizedUsdProfit: 1_200,
      });
      const history = await ctx.get(`/transactions/by-account/${exchangeId}`);
      expect(history.status).toBe(200);
      expect(history.body).toEqual([
        expect.objectContaining({
          type: 'adjustment',
          categoryId: 'opening_position',
          amount: 0.2,
          currency: btc,
          usdValue: 12_000,
        }),
      ]);
    });

    it('без операций и без записи о начальной позиции остаток оценивается по текущему курсу', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      // Баланс, записанный мимо операций (прямая правка остатка): истории у него нет.
      await ctx.dataSource.query(
        `INSERT INTO account_balances (id, account_id, currency, balance)
         VALUES (gen_random_uuid(), $1, $2, 0.2)`,
        [ctx.accountId, btc],
      );

      expect(positionOf(await portfolio(), btc)).toMatchObject({
        quantity: 0.2,
        averageUsdPrice: 60_000,
        unrealizedUsdProfit: 0,
      });
    });
  });

  describe('начальная позиция как операция', () => {
    it('не попадает в доходы и расходы аналитики', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      await openPositionOk({ currency: btc, amount: 0.5, usdValue: 20_000 });

      const res = await ctx.get(
        '/transactions/stats/analytics?startDate=2026-11-01&endDate=2026-11-30',
      );

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        totalIncome: 0,
        totalExpense: 0,
        incomeByCurrency: {},
        expenseByCurrency: {},
        categoryBreakdown: [],
      });
    });

    it('видна в истории счёта корректировкой с категорией «Начальная позиция»', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      const opening = await openPositionOk({ currency: btc, amount: 0.5, usdValue: 20_000 });

      const res = await ctx.get(`/transactions/${opening.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        type: 'adjustment',
        categoryId: 'opening_position',
        amount: 0.5,
        currency: btc,
        usdValue: 20_000,
        isDebtRelated: false,
      });
    });

    it('в фиате отклоняется', async () => {
      const res = await openPosition({ currency: 'USD', amount: 100 });

      expect(res.status).toBe(400);
    });

    it('на чужой счёт отклоняется', async () => {
      const btc = await addCrypto('bitcoin', 60_000);
      const other = await setupCryptoTestContext();
      try {
        const res = await openPosition({ currency: btc, amount: 0.1, accountId: other.accountId });
        expect(res.status).toBe(403);
      } finally {
        await other.closeAndCleanup();
      }
    });
  });
});
