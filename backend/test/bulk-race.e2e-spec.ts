import { randomUUID } from 'crypto';
import type { EntityManager } from 'typeorm';
import type request from 'supertest';
import {
  setupHistoryTestContext,
  seedBalance,
  seedTransaction,
  readBalance,
  type HistoryTestContext,
} from './helpers/history-test-db';

const START = 1_000_000;

interface BulkBody {
  changed: number;
  skipped: { reason: string; count: number }[];
  undoToken?: string;
}

describe('Массовая правка рядом с другими операциями', () => {
  let ctx: HistoryTestContext;

  beforeEach(async () => {
    ctx = await setupHistoryTestContext();
    await seedBalance(ctx, ctx.accountId, 'UZS', START);
    await seedBalance(ctx, ctx.secondAccountId, 'UZS', START);
  }, 30_000);

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const bulk = (ids: string[], action: object) =>
    ctx.post('/transactions/bulk', { selection: { ids }, action });
  const row = async (id: string) => {
    const rows: { type: string; category_id: string; to_account_id: string | null }[] =
      await ctx.dataSource.query(
        'SELECT type, category_id, to_account_id FROM transactions WHERE id = $1',
        [id],
      );
    return rows.at(0);
  };
  const debtsOf = async (id: string): Promise<unknown[]> =>
    ctx.dataSource.query('SELECT id FROM debts WHERE source_transaction_id = $1', [id]);

  const lock = (manager: EntityManager, ids: string[]) =>
    manager.query('SELECT id FROM transactions WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids]);
  const addDebt = (
    manager: EntityManager,
    column: 'source_transaction_id' | 'fee_transaction_id',
    id: string,
  ) =>
    manager.query(
      `INSERT INTO debts (id, user_id, name, total_amount, remaining_amount, debt_type, currency, person_name, account_id, ${column})
       VALUES ($1, $2, 'Долг от Иван', 50, 50, 'given', 'UZS', 'Иван', $3, $4)`,
      [randomUUID(), ctx.userId, ctx.accountId, id],
    );

  /** `first` держит замки, `send` упирается в них и отвечает уже после её коммита. */
  const overtake = async (
    first: (manager: EntityManager) => Promise<unknown>,
    send: () => request.Test,
    then?: (manager: EntityManager) => Promise<unknown>,
  ): Promise<request.Response> => {
    let response: Promise<request.Response> | undefined;
    await ctx.dataSource.transaction(async (manager) => {
      await first(manager);
      response = Promise.resolve(send());
      for (let i = 0; i < 100; i++) {
        const blocked: unknown[] = await manager.query(
          'SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))',
        );
        if (blocked.length > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await then?.(manager);
    });
    if (!response) throw new Error('Запрос не отправлен');
    return response;
  };

  describe('расход делят, пока правка ждёт его замка', () => {
    it.each<[string, () => object]>([
      ['удаление', () => ({ kind: 'delete' })],
      ['категория', () => ({ kind: 'category', categoryId: 'transport' })],
      ['перевод', () => ({ kind: 'transfer', toAccountId: ctx.secondAccountId })],
      ['счёт', () => ({ kind: 'account', accountId: ctx.secondAccountId })],
      ['тег', () => ({ kind: 'tag', tag: 'отпуск' })],
    ])('%s его не трогает', async (_name, action) => {
      const id = await seedTransaction(ctx);

      const res = await overtake(
        async (manager) => {
          await lock(manager, [id]);
          await addDebt(manager, 'source_transaction_id', id);
        },
        () => bulk([id], action()),
      );

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ changed: 0, skipped: [{ reason: 'locked', count: 1 }] });
      expect(await row(id)).toEqual({
        type: 'expense',
        category_id: 'food',
        to_account_id: null,
      });
      expect(await debtsOf(id)).toHaveLength(1);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(START);
    });

    it('делят вторую половину оплаты — первая тоже остаётся', async () => {
      const paymentGroupId = randomUUID();
      const half = await seedTransaction(ctx, { paymentGroupId });
      const other = await seedTransaction(ctx, { paymentGroupId, accountId: ctx.secondAccountId });

      const res = await overtake(
        async (manager) => {
          await lock(manager, [half, other]);
          await addDebt(manager, 'source_transaction_id', other);
        },
        () => bulk([half], { kind: 'delete' }),
      );

      expect(res.body).toMatchObject({ changed: 0, skipped: [{ reason: 'locked', count: 1 }] });
      expect(await row(half)).toBeDefined();
      expect(await row(other)).toBeDefined();
    });

    it('операция стала комиссией Долга — переводом её не сделать', async () => {
      const id = await seedTransaction(ctx, { categoryId: 'commission' });

      const res = await overtake(
        async (manager) => {
          await lock(manager, [id]);
          await addDebt(manager, 'fee_transaction_id', id);
        },
        () => bulk([id], { kind: 'transfer', toAccountId: ctx.secondAccountId }),
      );

      expect(res.body).toMatchObject({ changed: 0, skipped: [{ reason: 'locked', count: 1 }] });
      expect((await row(id))?.type).toBe('expense');
    });

    it('по фильтру число не сошлось — 409, ничего не записано', async () => {
      const id = await seedTransaction(ctx, { createdAt: new Date('2026-10-20T08:00:00Z') });

      const res = await overtake(
        async (manager) => {
          await lock(manager, [id]);
          await addDebt(manager, 'source_transaction_id', id);
        },
        () =>
          ctx.post('/transactions/bulk', {
            selection: {
              filter: { categoryIds: ['food'] },
              asOf: '2026-10-25T00:00:00.000Z',
              expectedCount: 1,
            },
            action: { kind: 'delete' },
          }),
      );

      expect(res.status).toBe(409);
      expect(await row(id)).toBeDefined();
    });

    it('настоящее разделение и удаление разом: расход с открытым долгом не пропадает', async () => {
      for (let round = 0; round < 5; round++) {
        const id = await seedTransaction(ctx, { amount: 1000 });

        const [split] = await Promise.all([
          ctx.patch(`/debts/split/${id}`, {
            add: [{ id: randomUUID(), personName: 'Иван', amount: 300 }],
          }),
          bulk([id], { kind: 'delete' }),
        ]);

        const kept = (await row(id)) !== undefined;
        expect({ status: split.status, kept }).toEqual(
          split.status === 200
            ? { status: 200, kept: true }
            : { status: split.status, kept: false },
        );
        expect(await debtsOf(id)).toHaveLength(kept ? 1 : 0);
      }
    });
  });

  it('операция, запирающая пару по id, и правка одной её половины ждут друг друга', async () => {
    const paymentGroupId = randomUUID();
    const pair = [
      await seedTransaction(ctx, { paymentGroupId }),
      await seedTransaction(ctx, { paymentGroupId, accountId: ctx.secondAccountId }),
    ].sort();

    const res = await overtake(
      (manager) => lock(manager, [pair[0]]),
      () => bulk([pair[1]], { kind: 'category', categoryId: 'transport' }),
      (manager) => lock(manager, [pair[1]]),
    );

    expect(res.status).toBe(200);
    for (const id of pair) expect((await row(id))?.category_id).toBe('transport');
  });

  it('вторую часть оплаты добавили, пока правка ждала: она не заперта — 409', async () => {
    const id = await seedTransaction(ctx);
    const paymentGroupId = randomUUID();

    const res = await overtake(
      async (manager) => {
        await lock(manager, [id]);
        await manager.query('UPDATE transactions SET payment_group_id = $2 WHERE id = $1', [
          id,
          paymentGroupId,
        ]);
        await manager.query(
          `INSERT INTO transactions (id, user_id, account_id, type, amount, currency, category_id, date, payment_group_id)
           SELECT $2, user_id, $3, type, amount, currency, category_id, date, payment_group_id
           FROM transactions WHERE id = $1`,
          [id, randomUUID(), ctx.secondAccountId],
        );
      },
      () => bulk([id], { kind: 'category', categoryId: 'transport' }),
    );

    expect(res.status).toBe(409);
    expect((await row(id))?.category_id).toBe('food');
  });

  it('разделённую после правки операцию отмена не возвращает — 409', async () => {
    const id = await seedTransaction(ctx, {
      type: 'transfer',
      categoryId: 'transfer',
      amount: 1000,
      toAccountId: ctx.secondAccountId,
      toAmount: 1000,
      toCurrency: 'UZS',
    });
    const changed = await bulk([id], { kind: 'category', categoryId: 'transport' });
    const split = await ctx.patch(`/debts/split/${id}`, {
      add: [{ id: randomUUID(), personName: 'Иван', amount: 300 }],
    });
    expect(split.status).toBe(200);

    const res = await ctx.post('/transactions/bulk/undo', {
      undoToken: (changed.body as BulkBody).undoToken,
    });

    expect(res.status).toBe(409);
    expect((await row(id))?.type).toBe('expense');
    expect(await readBalance(ctx, ctx.secondAccountId, 'UZS')).toBe(START - 1000);
  });

  it('правок больше, чем соединений в пуле: ни одна не ждёт второго соединения', async () => {
    const categoryId = randomUUID();
    await ctx.dataSource.query(
      `INSERT INTO categories (id, user_id, name, icon, color, type, sort_order, is_frequent)
       VALUES ($1, $2, 'Своя', 'tag', '#000000', 'expense', 0, true)`,
      [categoryId, ctx.userId],
    );
    const ids = await Promise.all(Array.from({ length: 25 }, () => seedTransaction(ctx)));

    const responses = await Promise.all(
      ids.map(async (id) => bulk([id], { kind: 'category', categoryId })),
    );

    expect(responses.map((res) => res.status)).toEqual(ids.map(() => 200));
  }, 15_000);
});
