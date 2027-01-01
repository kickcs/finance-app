import { randomUUID } from 'crypto';
import {
  createOtherUser,
  readBalance,
  seedBalance,
  setupHistoryTestContext,
  type HistoryTestContext,
} from './helpers/history-test-db';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import {
  CardAccountMappingOrmEntity,
  ImportedTransactionOrmEntity,
} from '../src/modules/telegram-import/infrastructure/persistence/typeorm';

const CARD = '*0001';
const CARD_PATH = `/telegram-import/cards/${encodeURIComponent(CARD)}`;
const MINUTE = 60_000;

interface Divergence {
  accountId: string;
  cardMask: string;
  bankBalance: number;
  appBalance: number;
  difference: number;
  pendingCount: number;
  lastMatchedAt: string | null;
  divergedAt: string;
  divergedMerchant: string | null;
}

/** Остаток счёта сверяется с тем, что банк прислал в уведомлениях его карты. */
describe('Сверка карты с банком', () => {
  let ctx: HistoryTestContext;
  /** Минуты назад → момент; одна точка отсчёта на тест. */
  let now: number;
  const ago = (minutes: number) => new Date(now - minutes * MINUTE);

  beforeAll(async () => {
    ctx = await setupHistoryTestContext();
  });

  afterAll(async () => {
    await clear();
    await ctx.closeAndCleanup();
  });

  beforeEach(async () => {
    now = Math.floor(Date.now() / MINUTE) * MINUTE;
    await clear();
    await seedBalance(ctx, ctx.accountId, 'UZS', 1000);
    await linkCard(ctx.userId, ctx.accountId);
  });

  async function clear() {
    const { userId, dataSource } = ctx;
    await dataSource.getRepository(ImportedTransactionOrmEntity).delete({ userId });
    await dataSource.getRepository(CardAccountMappingOrmEntity).delete({ userId });
    await dataSource.getRepository(TransactionOrmEntity).delete({ userId });
    await dataSource.query(
      'DELETE FROM account_balances WHERE account_id IN (SELECT id FROM accounts WHERE user_id = $1)',
      [userId],
    );
  }

  async function linkCard(userId: string, accountId: string, cardMask = CARD) {
    await ctx.dataSource
      .getRepository(CardAccountMappingOrmEntity)
      .insert({ userId, accountId, cardMask });
  }

  async function notify(
    minutesAgo: number,
    balanceAfter: number | null,
    fields: Partial<ImportedTransactionOrmEntity> = {},
  ) {
    await ctx.dataSource.getRepository(ImportedTransactionOrmEntity).insert({
      userId: ctx.userId,
      rawText: 'test',
      type: 'expense',
      amount: '10',
      currency: 'UZS',
      merchant: `SHOP ${minutesAgo}`,
      cardMask: CARD,
      occurredAt: ago(minutesAgo),
      balanceAfter: balanceAfter === null ? null : String(balanceAfter),
      dedupHash: randomUUID(),
      status: 'confirmed',
      ...fields,
    });
  }

  const spend = (amount: number, date: Date) =>
    ctx
      .post('/transactions', {
        accountId: ctx.accountId,
        categoryId: 'cafe',
        amount,
        currency: 'UZS',
        type: 'expense',
        date: date.toISOString(),
      })
      .expect(201);

  const divergences = async () => {
    const response = await ctx.get('/telegram-import/divergences').expect(200);
    return (response.body as { items: Divergence[] }).items;
  };

  /** Банк видел трату на 300, которой в приложении нет. */
  async function loseExpense() {
    await notify(50, 1000);
    for (const minutes of [40, 30, 20]) await notify(minutes, 700);
  }

  const align = (difference: number, id: string = randomUUID()) =>
    ctx.post(`${CARD_PATH}/align`, { id, difference });
  const hide = (difference: number | null) =>
    ctx.put(`${CARD_PATH}/hidden-difference`, { difference });

  it('показывает, на сколько и с какого уведомления остатки разошлись', async () => {
    await loseExpense();

    expect(await divergences()).toEqual([
      {
        accountId: ctx.accountId,
        cardMask: CARD,
        currency: 'UZS',
        bankBalance: 700,
        appBalance: 1000,
        difference: -300,
        pendingCount: 0,
        lastMatchedAt: ago(50).toISOString(),
        divergedAt: ago(40).toISOString(),
        divergedMerchant: 'SHOP 40',
      },
    ]);
  });

  it('молчит, пока разошлись только два уведомления', async () => {
    await notify(50, 1000);
    for (const minutes of [30, 20]) await notify(minutes, 700);
    expect(await divergences()).toEqual([]);
  });

  it('сверяет с остатком на время уведомления, а не с нынешним', async () => {
    for (const minutes of [40, 30, 20]) await notify(minutes, 1000);
    await spend(100, ago(5));
    expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(900);
    expect(await divergences()).toEqual([]);

    await spend(50, ago(60));
    expect(await divergences()).toMatchObject([{ difference: 50, appBalance: 950 }]);
  });

  it('учитывает приход от перевода с другого счёта', async () => {
    await seedBalance(ctx, ctx.secondAccountId, 'UZS', 500);
    for (const minutes of [40, 30, 20]) await notify(minutes, 1000);
    await ctx
      .post('/transactions', {
        accountId: ctx.secondAccountId,
        toAccountId: ctx.accountId,
        categoryId: 'transfer',
        amount: 200,
        currency: 'UZS',
        type: 'transfer',
        date: ago(5).toISOString(),
      })
      .expect(201);
    expect(await divergences()).toEqual([]);
  });

  it('неподтверждённые импорты тревоги не поднимают', async () => {
    for (const [minutes, balance] of [
      [40, 990],
      [30, 980],
      [20, 970],
    ]) {
      await notify(minutes, balance, { status: 'pending' });
    }
    expect(await divergences()).toEqual([]);
  });

  it('счёт не ведёт валюту карты — сверять не с чем', async () => {
    await loseExpense();
    await ctx.dataSource.query('DELETE FROM account_balances WHERE account_id = $1', [
      ctx.accountId,
    ]);
    await seedBalance(ctx, ctx.accountId, 'USD', 5);
    expect(await divergences()).toEqual([]);
  });

  it('чужих уведомлений не видит', async () => {
    const other = await createOtherUser(ctx);
    await loseExpense();
    const response = await ctx
      .get('/telegram-import/divergences')
      .set('Authorization', `Bearer ${ctx.tokenFor(other.userId)}`)
      .expect(200);
    expect(response.body).toEqual({ items: [] });
  });

  describe('Добавить операцию', () => {
    it('недостающая операция убирает расхождение', async () => {
      await loseExpense();
      const [{ divergedAt }] = await divergences();
      await spend(300, new Date(divergedAt));
      expect(await divergences()).toEqual([]);
    });

    it('даже если записана сегодняшней датой и после неё были другие', async () => {
      await loseExpense();
      await spend(300, ago(10));
      expect(await divergences()).toEqual([]);

      await spend(50, ago(5));
      expect(await divergences()).toEqual([]);
      await align(-300).expect(409);
    });
  });

  describe('Выровнять', () => {
    it('ставит остаток банка и убирает расхождение', async () => {
      await loseExpense();
      const response = await align(-300).expect(201);
      expect(response.body).toMatchObject({
        type: 'adjustment',
        amount: 300,
        isDebtRelated: true,
        date: ago(20).toISOString(),
      });
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(700);
      expect(await divergences()).toEqual([]);
    });

    it('операции, записанные после уведомления, остаются в остатке', async () => {
      await loseExpense();
      await spend(100, ago(5));
      await align(-300).expect(201);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(600);
    });

    it('отмена возвращает и остаток, и расхождение', async () => {
      await loseExpense();
      const id = randomUUID();
      await align(-300, id).expect(201);
      await ctx.delete(`/transactions/${id}`).expect(204);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(1000);
      expect(await divergences()).toHaveLength(1);
    });

    it('повтор с тем же ключом второй раз не двигает остаток', async () => {
      await loseExpense();
      const id = randomUUID();
      await align(-300, id).expect(201);
      const repeat = await align(-300, id).expect(201);
      expect(repeat.body).toMatchObject({ id, amount: 300 });
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(700);
    });

    it('из двух одновременных нажатий проходит одно', async () => {
      await loseExpense();
      const responses = await Promise.all([align(-300), align(-300)]);
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(700);
    });

    it('разница успела измениться — остаток не тронут', async () => {
      await loseExpense();
      await spend(100, ago(35));
      const response = await align(-300).expect(409);
      expect(response.body).toMatchObject({ message: 'Разница с банком изменилась' });
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(900);
    });

    it('непривязанная карта — 404', async () => {
      await ctx
        .post(`/telegram-import/cards/${encodeURIComponent('*9999')}/align`, {
          id: randomUUID(),
          difference: -300,
        })
        .expect(404);
    });

    it('чужую карту выровнять нельзя', async () => {
      const other = await createOtherUser(ctx);
      await loseExpense();
      await align(-300)
        .set('Authorization', `Bearer ${ctx.tokenFor(other.userId)}`)
        .expect(404);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(1000);
    });
  });

  describe('Скрыть', () => {
    it('прячет, пока разница та же, и показывает новую', async () => {
      await loseExpense();
      await hide(-300).expect(200);
      expect(await divergences()).toEqual([]);

      await notify(10, 650);
      expect(await divergences()).toMatchObject([{ difference: -350 }]);
    });

    it('сошлось по уведомлениям, пересланным уже после скрытия, — новое расхождение видно', async () => {
      await loseExpense();
      await hide(-300).expect(200);

      await spend(300, ago(40));
      await notify(15, 700);
      for (const minutes of [8, 6, 4]) await notify(minutes, 400);
      expect(await divergences()).toMatchObject([{ difference: -300 }]);
    });

    it('скрытое можно вернуть', async () => {
      await loseExpense();
      await hide(-300).expect(200);
      await hide(null).expect(200);
      expect(await divergences()).toHaveLength(1);
    });

    it('чужую карту скрыть нельзя', async () => {
      const other = await createOtherUser(ctx);
      await loseExpense();
      await hide(-300)
        .set('Authorization', `Bearer ${ctx.tokenFor(other.userId)}`)
        .expect(404);
      expect(await divergences()).toHaveLength(1);
    });

    it('без разницы в теле — 400, а не «вернуть скрытое»', async () => {
      await ctx.put(`${CARD_PATH}/hidden-difference`, {}).expect(400);
    });
  });
});
