import { CommandBus } from '@nestjs/cqrs';
import {
  addCryptoCurrency,
  addStablecoinCurrency,
  setCryptoRate,
  setupCryptoTestContext,
  type CryptoTestContext,
} from './helpers/crypto-test-db';
import { SnapshotPortfolioValuesCommand } from '../src/modules/crypto/application/commands/snapshot-portfolio-values/snapshot-portfolio-values.command';
import { PortfolioSnapshotScheduler } from '../src/modules/crypto/application/services/portfolio-snapshot.scheduler';

const DAY_1 = '2026-11-01T12:00:00.000Z';
const DAY_2 = '2026-11-02T12:00:00.000Z';

interface HistoryPoint {
  date: string;
  usdValue: number;
}

describe('Портфель: экран валюты и история стоимости', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const openPosition = async (currency: string, amount: number, usdValue?: number) => {
    const res = await ctx.post('/transactions/opening-position', {
      accountId: ctx.accountId,
      date: DAY_1,
      currency,
      amount,
      ...(usdValue === undefined ? {} : { usdValue }),
    });
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  };

  const create = async (body: Record<string, unknown>) => {
    const res = await ctx.post('/transactions', { accountId: ctx.accountId, date: DAY_2, ...body });
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  };

  describe('история операций одной валюты', () => {
    it('лента с фильтром по валюте отдаёт операции, где валюта на любой стороне', async () => {
      const usdt = await addStablecoinCurrency(ctx, 'tether');
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      const eth = await addCryptoCurrency(ctx, 'ethereum', 3_000);

      const btcOpening = await openPosition(btc, 0.1, 4_000);
      await openPosition(usdt, 10_000);
      await openPosition(eth, 1, 2_000);
      const buy = await create({
        type: 'transfer',
        categoryId: 'transfer',
        toAccountId: ctx.accountId,
        amount: 6_000,
        currency: usdt,
        toAmount: 0.1,
        toCurrency: btc,
      });
      const spend = await create({
        type: 'expense',
        categoryId: 'groceries',
        amount: 0.01,
        currency: btc,
      });
      await create({ type: 'expense', categoryId: 'groceries', amount: 50_000, currency: 'UZS' });

      const res = await ctx.get(`/transactions?currency=${encodeURIComponent(btc)}`);

      expect(res.status).toBe(200);
      const ids = (res.body as { data: Array<{ id: string }> }).data.map((t) => t.id);
      expect(ids.sort()).toEqual([btcOpening, buy, spend].sort());
    });
  });

  describe('история стоимости', () => {
    // Задача обходит всех владельцев крипты в общей базе — убираем чужие снимки, которых не было до теста.
    let existingSnapshots: Set<string>;
    const snapshotKeys = async () => {
      const rows: Array<{ key: string }> = await ctx.dataSource.query(
        `SELECT user_id || '/' || date AS key FROM portfolio_value_snapshots`,
      );
      return rows.map((r) => r.key);
    };

    beforeEach(async () => {
      existingSnapshots = new Set(await snapshotKeys());
    });

    afterEach(async () => {
      const added = (await snapshotKeys()).filter((key) => !existingSnapshots.has(key));
      if (added.length > 0) {
        await ctx.dataSource.query(
          `DELETE FROM portfolio_value_snapshots WHERE user_id || '/' || date = ANY($1)`,
          [added],
        );
      }
    });

    const snapshotAt = (iso: string) =>
      ctx.app.get(CommandBus).execute(new SnapshotPortfolioValuesCommand(new Date(iso)));

    const history = async (): Promise<HistoryPoint[]> => {
      const res = await ctx.get('/crypto/portfolio/history');
      expect(res.status).toBe(200);
      return res.body as HistoryPoint[];
    };

    it('ежедневная задача пишет снимок стоимости в USD, запрос отдаёт ряд по дням', async () => {
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      await openPosition(btc, 0.5, 20_000);

      await snapshotAt('2026-11-10T18:55:00.000Z');
      await setCryptoRate(ctx, btc, 70_000);
      await snapshotAt('2026-11-11T18:55:00.000Z');

      expect(await history()).toEqual([
        { date: '2026-11-10', usdValue: 30_000 },
        { date: '2026-11-11', usdValue: 35_000 },
      ]);
    });

    it('повторный запуск в тот же день не добавляет точку, а обновляет её', async () => {
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      await openPosition(btc, 1, 20_000);

      await snapshotAt('2026-11-10T10:00:00.000Z');
      await setCryptoRate(ctx, btc, 61_000);
      await snapshotAt('2026-11-10T18:55:00.000Z');

      expect(await history()).toEqual([{ date: '2026-11-10', usdValue: 61_000 }]);
    });

    it('день снимка — календарный день в часовом поясе пользователя', async () => {
      await ctx.dataSource.query(`UPDATE profiles SET timezone = 'Asia/Tashkent' WHERE id = $1`, [
        ctx.userId,
      ]);
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      await openPosition(btc, 1, 20_000);

      // 20:00 UTC — уже 01:00 следующего дня в Ташкенте.
      await snapshotAt('2026-11-10T20:00:00.000Z');

      expect(await history()).toEqual([{ date: '2026-11-11', usdValue: 60_000 }]);
    });

    it('у части монет нет курса — снимок за день не пишется, а не проседает', async () => {
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      const pepe = await addCryptoCurrency(ctx, 'pepe');
      await openPosition(btc, 0.5, 20_000);
      await openPosition(pepe, 1_000_000, 10);

      await snapshotAt('2026-11-10T18:55:00.000Z');

      expect(await history()).toEqual([]);
    });

    it('без криптовалюты снимков нет, история пустая', async () => {
      await snapshotAt('2026-11-10T18:55:00.000Z');

      expect(await history()).toEqual([]);
    });

    it('задача по расписанию пишет снимок за сегодня', async () => {
      const btc = await addCryptoCurrency(ctx, 'bitcoin', 60_000);
      await openPosition(btc, 0.25, 10_000);

      await ctx.app.get(PortfolioSnapshotScheduler).handleCron();

      const points = await history();
      expect(points).toHaveLength(1);
      expect(points[0].usdValue).toBe(15_000);
      expect(points[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });
});
