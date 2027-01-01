import { TimezoneUserResolverService } from '../src/modules/recurring-subscription/application/services/timezone-user-resolver.service';
import { setupHistoryTestContext, type HistoryTestContext } from './helpers/history-test-db';

describe('PATCH /profiles/me: часовой пояс', () => {
  let ctx: HistoryTestContext;

  beforeAll(async () => {
    ctx = await setupHistoryTestContext('Asia/Tashkent');
  }, 30_000);
  afterAll(() => ctx.closeAndCleanup());

  const stored = async () => {
    const rows: { timezone: string }[] = await ctx.dataSource.query(
      'SELECT timezone FROM profiles WHERE id = $1',
      [ctx.userId],
    );
    return rows[0].timezone;
  };

  // Сокращения и смещения Intl принимает, а Postgres не знает или читает иначе.
  it.each(['Etc/Unknown', 'AET', 'IST', '+0500', '+05:00', 'US/Pacific-New', '', null, 5])(
    '%p — 400, прежний остаётся',
    async (timezone) => {
      const res = await ctx.patch('/profiles/me', { timezone });

      expect(res.status).toBe(400);
      expect(await stored()).toBe('Asia/Tashkent');
    },
  );

  it.each(['UTC', 'Etc/GMT+5', 'Asia/Kolkata', 'America/Argentina/Buenos_Aires', 'Asia/Tashkent'])(
    '%s сохраняется, и крон его понимает',
    async (timezone) => {
      const res = await ctx.patch('/profiles/me', { timezone });

      expect(res.status).toBe(200);
      expect(await stored()).toBe(timezone);
      const resolver = ctx.app.get(TimezoneUserResolverService);
      await expect(resolver.getUsersDueForNotification()).resolves.toBeInstanceOf(Array);
      await expect(resolver.todayOf(ctx.userId)).resolves.toBeInstanceOf(Date);
    },
  );

  it('правка без пояса его не трогает', async () => {
    const res = await ctx.patch('/profiles/me', { name: 'Новое имя' });

    expect(res.status).toBe(200);
    expect(await stored()).toBe('Asia/Tashkent');
  });
});
