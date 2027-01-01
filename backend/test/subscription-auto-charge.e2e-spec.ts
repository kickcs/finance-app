import { CommandBus } from '@nestjs/cqrs';
import { ProcessAutoChargesCommand } from '../src/modules/recurring-subscription/application/commands/process-auto-charges/process-auto-charges.command';
import { TimezoneUserResolverService } from '../src/modules/recurring-subscription/application/services/timezone-user-resolver.service';
import {
  PUSH_NOTIFICATION_SERVICE,
  type IPushNotificationService,
} from '../src/modules/notification/application/services/push-notification.service';
import { formatDateInTz } from '../src/shared/utils/date';
import { setupCryptoTestContext, type CryptoTestContext } from './helpers/crypto-test-db';

const TZ = 'Asia/Tashkent';
const day = (shift: number) => formatDateInTz(new Date(Date.now() + shift * 86_400_000), TZ);

interface SubscriptionBody {
  id: string;
  billingDate: string;
}

describe('Автосписание подписки: пропущенный срок', () => {
  let ctx: CryptoTestContext;
  let categoryId: string;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
    await ctx.post('/transactions', {
      accountId: ctx.accountId,
      type: 'income',
      categoryId: 'salary',
      amount: 1000,
      currency: 'UZS',
      date: new Date().toISOString(),
    });
    const category = await ctx.post('/categories', {
      name: 'Подписки',
      icon: 'music',
      color: '#000000',
      type: 'expense',
    });
    categoryId = (category.body as { id: string }).id;
    jest
      .spyOn(ctx.app.get(TimezoneUserResolverService), 'getUsersDueForNotification')
      .mockResolvedValue([
        { userId: ctx.userId, timezone: TZ, notificationHour: 12, language: 'ru' },
      ]);
  }, 30_000);

  afterEach(async () => {
    await ctx.dataSource.query('DELETE FROM recurring_subscriptions WHERE user_id = $1', [
      ctx.userId,
    ]);
    await ctx.dataSource.query('DELETE FROM notification_log WHERE user_id = $1', [ctx.userId]);
    await ctx.dataSource.query('DELETE FROM categories WHERE user_id = $1', [ctx.userId]);
    await ctx.closeAndCleanup();
  });

  const runCron = () => ctx.app.get(CommandBus).execute(new ProcessAutoChargesCommand());

  const subscribe = async (body: Record<string, unknown> = {}): Promise<SubscriptionBody> => {
    const res = await ctx.post('/recurring-subscriptions', {
      name: 'Музыка',
      amount: 100,
      currency: 'UZS',
      icon: 'music',
      color: '#000000',
      frequency: 'weekly',
      billingDate: day(4),
      accountId: ctx.accountId,
      categoryId,
      autoCharge: true,
      ...body,
    });
    expect(res.status).toBe(201);
    return res.body as SubscriptionBody;
  };

  /** Сервер лежал в окне списания: дата осталась в прошлом. */
  const stickAt = (id: string, shift: number) =>
    ctx.dataSource.query('UPDATE recurring_subscriptions SET billing_date = $2 WHERE id = $1', [
      id,
      day(shift),
    ]);

  const charges = async (): Promise<string[]> => {
    const rows: { date: Date }[] = await ctx.dataSource.query(
      `SELECT date FROM transactions WHERE user_id = $1 AND type = 'expense' ORDER BY date`,
      [ctx.userId],
    );
    return rows.map((row) => formatDateInTz(row.date, TZ));
  };
  const billingDate = async (id: string) => {
    const rows: { d: string }[] = await ctx.dataSource.query(
      'SELECT billing_date::text AS d FROM recurring_subscriptions WHERE id = $1',
      [id],
    );
    return rows[0].d;
  };
  const balance = async () => {
    const rows: { balance: string }[] = await ctx.dataSource.query(
      `SELECT balance FROM account_balances WHERE account_id = $1 AND currency = 'UZS'`,
      [ctx.accountId],
    );
    return Number(rows[0].balance);
  };

  it('три пропущенных срока — одно списание за последний, дальше по расписанию', async () => {
    const { id } = await subscribe();
    await stickAt(id, -17);

    await runCron();
    await runCron();

    expect(await charges()).toEqual([day(-3)]);
    expect(await billingDate(id)).toBe(day(4));
    expect(await balance()).toBe(900);
  });

  it('два одновременных прогона списывают один раз', async () => {
    const { id } = await subscribe();
    await stickAt(id, -3);

    await Promise.all([runCron(), runCron()]);

    expect(await charges()).toEqual([day(-3)]);
    expect(await billingDate(id)).toBe(day(4));
  });

  it('срок сегодня списывается сегодня, будущий — ждёт', async () => {
    const today = await subscribe({ billingDate: day(0) });
    const later = await subscribe({ billingDate: day(1) });

    await runCron();

    expect(await charges()).toEqual([day(0)]);
    expect(await billingDate(today.id)).toBe(day(7));
    expect(await billingDate(later.id)).toBe(day(1));
  });

  it('сроки до включения автосписания не догоняются', async () => {
    await subscribe({ billingDate: day(-3) });
    const manual = await subscribe({ autoCharge: false });
    await stickAt(manual.id, -10);
    await ctx.patch(`/recurring-subscriptions/${manual.id}`, { autoCharge: true });

    await runCron();

    expect(await charges()).toEqual([]);
    expect(await billingDate(manual.id)).toBe(day(4));
  });

  it('неудачное списание повторяется, но сообщает о сбое один раз за срок', async () => {
    const sendToUser = jest.spyOn(
      ctx.app.get<IPushNotificationService>(PUSH_NOTIFICATION_SERVICE),
      'sendToUser',
    );
    const { id } = await subscribe({ accountId: undefined });
    await stickAt(id, -1);

    await runCron();
    expect(sendToUser.mock.calls.map(([, , options]) => options?.dedupKey)).toEqual([
      `subscription_failed:${id}:${day(-1)}`,
    ]);
    expect(await billingDate(id)).toBe(day(-1));

    await ctx.patch(`/recurring-subscriptions/${id}`, { accountId: ctx.accountId });
    await runCron();
    expect(await charges()).toEqual([day(-1)]);
  });

  describe('«сегодня» — день пользователя, а не UTC', () => {
    /** Подменяется только Date: таймеры нужны самому приложению и драйверу БД. */
    const setNow = (now: string) =>
      jest.useFakeTimers({
        now: new Date(now),
        doNotFake: [
          'hrtime',
          'nextTick',
          'performance',
          'queueMicrotask',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
        ],
      });
    afterEach(() => jest.useRealTimers());

    it('Ташкент, 10 декабря 02:00: срок 9-го уже прошёл и не догоняется', async () => {
      setNow('2026-12-09T21:00:00Z');
      const created = await subscribe({ billingDate: '2026-12-09' });
      const enabled = await subscribe({ billingDate: '2026-12-09', autoCharge: false });
      await ctx.patch(`/recurring-subscriptions/${enabled.id}`, { autoCharge: true });
      const resumed = await subscribe({ billingDate: '2026-12-16' });
      await ctx.patch(`/recurring-subscriptions/${resumed.id}/pause`, {});
      await ctx.dataSource.query(
        `UPDATE recurring_subscriptions SET billing_date = '2026-12-09' WHERE id = $1`,
        [resumed.id],
      );
      await ctx.patch(`/recurring-subscriptions/${resumed.id}/resume`, {});

      await runCron();

      expect({
        created: await billingDate(created.id),
        enabled: await billingDate(enabled.id),
        resumed: await billingDate(resumed.id),
        charges: await charges(),
      }).toEqual({
        created: '2026-12-16',
        enabled: '2026-12-16',
        resumed: '2026-12-16',
        charges: [],
      });
    });

    it('Нью-Йорк, 8 декабря 21:00: сегодняшний срок остаётся, хотя в UTC уже 9-е', async () => {
      await ctx.dataSource.query(
        `UPDATE profiles SET timezone = 'America/New_York' WHERE id = $1`,
        [ctx.userId],
      );
      setNow('2026-12-09T02:00:00Z');

      const { id } = await subscribe({ billingDate: '2026-12-08' });

      expect(await billingDate(id)).toBe('2026-12-08');
    });

    it('ближайшие подписки: вчерашнего срока нет, окно считается от дня пользователя', async () => {
      const manual = { autoCharge: false, frequency: 'monthly' };
      const names = { yesterday: '2026-12-09', today: '2026-12-10', edge: '2026-12-17' };
      for (const [name, billingDate] of Object.entries({ ...names, beyond: '2026-12-18' })) {
        await subscribe({ ...manual, name, billingDate });
      }
      setNow('2026-12-09T21:00:00Z');

      const res = await ctx.get('/recurring-subscriptions/upcoming?days=7');

      const rows = res.body as { name: string; billingDate: string }[];
      expect(rows.map((row) => [row.name, row.billingDate.slice(0, 10)])).toEqual([
        ['today', '2026-12-10'],
        ['edge', '2026-12-17'],
      ]);
    });
  });
});
