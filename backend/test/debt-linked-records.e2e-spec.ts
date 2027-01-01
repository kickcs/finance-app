import {
  setupHistoryTestContext,
  seedBalance,
  readBalance,
  seedTransaction,
  type HistoryTestContext,
} from './helpers/history-test-db';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import { DebtOrmEntity } from '../src/modules/debt/infrastructure/persistence/typeorm/debt.orm-entity';
import { LinkedRecordsService } from '../src/modules/debt/application/linked-records';

const DATE = '2026-12-10T12:00:00.000Z';
const NEW_DATE = '2026-12-05T12:00:00.000Z';
const START = 1_000_000;

interface Created {
  id: string;
}

/** Одна таблица «вид связи × действие» для ленты, одиночной и массовой правки и удаления. */
describe('Запись, за которой стоит Долг', () => {
  let ctx: HistoryTestContext;

  beforeAll(async () => {
    ctx = await setupHistoryTestContext();
  });

  afterAll(async () => {
    await ctx.closeAndCleanup();
  });

  beforeEach(async () => {
    const { userId } = ctx;
    await ctx.dataSource.getRepository(TransactionOrmEntity).delete({ userId });
    await ctx.dataSource.getRepository(DebtOrmEntity).delete({ userId });
    await ctx.dataSource.query(
      'DELETE FROM account_balances WHERE account_id IN (SELECT id FROM accounts WHERE user_id = $1)',
      [userId],
    );
    await seedBalance(ctx, ctx.accountId, 'UZS', START);
    await seedBalance(ctx, ctx.secondAccountId, 'UZS', START);
  });

  const created = async (path: string, body: object): Promise<Created> => {
    const res = await ctx.post(path, body);
    expect(res.status).toBe(201);
    return res.body as Created;
  };

  /** Выдача тремя запросами — так её пишет клиент из кэша PWA. */
  const issue = async (over: { type?: 'given' | 'taken'; fee?: number } = {}) => {
    const given = (over.type ?? 'given') === 'given';
    const record = await created('/transactions', {
      accountId: ctx.accountId,
      categoryId: given ? 'debt_given' : 'debt_taken',
      amount: 1000,
      currency: 'UZS',
      type: given ? 'expense' : 'income',
      description: 'Дал в долг: Иван',
      date: DATE,
      isDebtRelated: true,
    });
    const debt = await created('/debts', {
      name: 'Долг от Иван',
      totalAmount: 1000,
      remainingAmount: 1000,
      debtType: given ? 'given' : 'taken',
      currency: 'UZS',
      personName: 'Иван',
      accountId: ctx.accountId,
      transactionId: record.id,
      createdAt: DATE,
      feeAmount: over.fee ?? 0,
    });
    const linked = await ctx.patch(`/transactions/${record.id}`, { debtId: debt.id });
    expect(linked.status).toBe(200);
    return {
      debtId: debt.id,
      recordId: record.id,
      feeId: (await debtOf(debt.id)).feeTransactionId,
    };
  };

  /** Расход 1000 и долги участников по 300. */
  const split = async (people = 2, secondPart = false) => {
    const record = await created('/transactions', {
      accountId: ctx.accountId,
      categoryId: 'cafe',
      amount: secondPart ? 600 : 1000,
      currency: 'UZS',
      type: 'expense',
      date: DATE,
      ...(secondPart ? { secondPart: { accountId: ctx.secondAccountId, amount: 400 } } : {}),
    });
    const debtIds: string[] = [];
    for (let i = 0; i < people; i++) {
      const debt = await created('/debts', {
        name: `Долг от Друг ${i}`,
        totalAmount: 300,
        remainingAmount: 300,
        debtType: 'given',
        currency: 'UZS',
        personName: `Друг ${i}`,
        accountId: ctx.accountId,
        sourceTransactionId: record.id,
        createdAt: DATE,
      });
      debtIds.push(debt.id);
    }
    return { recordId: record.id, debtIds };
  };

  const debtOf = (id: string) =>
    ctx.dataSource.getRepository(DebtOrmEntity).findOneOrFail({ where: { id } });
  const recordOf = (id: string) =>
    ctx.dataSource.getRepository(TransactionOrmEntity).findOne({ where: { id } });
  const balance = (accountId = ctx.accountId) => readBalance(ctx, accountId, 'UZS');
  const edit = (id: string, body: object) => ctx.patch(`/transactions/${id}`, body);
  const remove = (id: string) => ctx.delete(`/transactions/${id}`);
  const bulk = (ids: string[], action: object) =>
    ctx.post('/transactions/bulk', { selection: { ids }, action });
  const bulkLocked = async (id: string) => {
    const res = await ctx.get('/transactions?pageSize=100');
    const rows = (res.body as { data: { id: string; bulkLocked: boolean }[] }).data;
    return rows.find((row) => row.id === id)?.bulkLocked;
  };

  describe('комиссия', () => {
    it('правка суммы меняет и Долг, и остаток счёта', async () => {
      const { debtId, feeId } = await issue({ fee: 10 });

      const res = await edit(feeId!, { amount: 15, type: 'expense', categoryId: 'commission' });

      expect(res.status).toBe(200);
      const debt = await debtOf(debtId);
      expect(Number(debt.feeAmount)).toBe(15);
      expect(Number(debt.remainingAmount)).toBe(1000);
      expect(await balance()).toBe(START - 1000 - 15);
    });

    it('удаление обнуляет комиссию и связь, и комиссию можно завести снова', async () => {
      const { debtId, feeId } = await issue({ fee: 10 });

      expect((await remove(feeId!)).status).toBe(204);

      const debt = await debtOf(debtId);
      expect(Number(debt.feeAmount)).toBe(0);
      expect(debt.feeTransactionId).toBeNull();
      expect(await balance()).toBe(START - 1000);

      const again = await ctx.patch(`/debts/${debtId}`, { feeAmount: 20 });
      expect(again.status).toBe(200);
      expect(await balance()).toBe(START - 1000 - 20);
    });

    it('категория, дата, счёт и описание правятся свободно, тип и валюта — нет', async () => {
      const { debtId, feeId } = await issue({ fee: 10 });

      const free = await edit(feeId!, {
        categoryId: 'other_expense',
        accountId: ctx.secondAccountId,
        date: NEW_DATE,
        description: 'Банк',
      });
      expect(free.status).toBe(200);
      expect(Number((await debtOf(debtId)).feeAmount)).toBe(10);

      for (const body of [
        { type: 'income', categoryId: 'salary' },
        { currency: 'USD' },
        { secondPart: { accountId: ctx.accountId, amount: 5 } },
      ]) {
        expect((await edit(feeId!, body)).status).toBe(400);
      }
      expect(await recordOf(feeId!)).toMatchObject({ type: 'expense', currency: 'UZS' });
    });

    it('массовая правка её не запирает, удаление пачкой обновляет Долг, «В перевод» пропускает', async () => {
      const { debtId, feeId } = await issue({ fee: 10 });
      expect(await bulkLocked(feeId!)).toBe(false);

      const transfer = await bulk([feeId!], {
        kind: 'transfer',
        toAccountId: ctx.secondAccountId,
      });
      expect(transfer.body).toMatchObject({
        changed: 0,
        skipped: [{ reason: 'locked', count: 1 }],
      });

      const tag = await bulk([feeId!], { kind: 'tag', tag: 'банк' });
      expect(tag.body).toMatchObject({ changed: 1, skipped: [] });

      const removed = await bulk([feeId!], { kind: 'delete' });
      expect(removed.body).toMatchObject({ changed: 1, skipped: [] });
      expect(await debtOf(debtId)).toMatchObject({ feeTransactionId: null });
      expect(Number((await debtOf(debtId)).feeAmount)).toBe(0);
      expect(await balance()).toBe(START - 1000);
    });
  });

  describe('выдача', () => {
    it('сумма, дата и счёт меняются и у Долга: возвращённое остаётся возвращённым', async () => {
      const { debtId, recordId } = await issue();
      await ctx.post(`/debts/${debtId}/payments`, { amount: 400, accountId: ctx.accountId });

      const res = await edit(recordId, {
        amount: 1500,
        date: NEW_DATE,
        accountId: ctx.secondAccountId,
      });

      expect(res.status).toBe(200);
      const debt = await debtOf(debtId);
      expect(Number(debt.totalAmount)).toBe(1500);
      expect(Number(debt.remainingAmount)).toBe(1100);
      expect(debt.createdAt.toISOString()).toBe(NEW_DATE);
      expect(debt.accountId).toBe(ctx.secondAccountId);
    });

    it('старый клиент правит операцию, потом Долг теми же значениями — сдвиг один', async () => {
      const { debtId, recordId } = await issue();

      await edit(recordId, { amount: 700, type: 'income', categoryId: 'debt_taken' });
      const res = await ctx.patch(`/debts/${debtId}`, {
        totalAmount: 700,
        debtType: 'taken',
        name: 'Долг для Иван',
      });

      expect(res.status).toBe(200);
      const debt = await debtOf(debtId);
      expect(debt.debtType).toBe('taken');
      expect(Number(debt.remainingAmount)).toBe(700);
      expect(await balance()).toBe(START + 700);
    });

    it('валюта, обычная категория, чужой долг и отвязка — 400, ничего не меняется', async () => {
      const { debtId, recordId } = await issue();
      const other = await issue();

      for (const body of [
        { currency: 'USD' },
        { categoryId: 'food' },
        { type: 'income' },
        { debtId: other.debtId },
        { debtId: null },
        { isDebtRelated: false },
      ]) {
        expect((await edit(recordId, body)).status).toBe(400);
      }
      expect(await recordOf(recordId)).toMatchObject({ debtId, categoryId: 'debt_given' });
    });

    it('направление из истории меняет и обычное имя Долга', async () => {
      const { debtId, recordId } = await issue();

      const res = await edit(recordId, { type: 'income', categoryId: 'debt_taken' });

      expect(res.status).toBe(200);
      expect(await debtOf(debtId)).toMatchObject({ debtType: 'taken', name: 'Долг для Иван' });
    });

    it('направление при платежах — 409', async () => {
      const { debtId, recordId } = await issue();
      await ctx.post(`/debts/${debtId}/payments`, { amount: 400, accountId: ctx.accountId });

      const res = await edit(recordId, { type: 'income', categoryId: 'debt_taken' });

      expect(res.status).toBe(409);
      expect((await debtOf(debtId)).debtType).toBe('given');
    });

    it('сумма закрытого долга и сумма не больше возвращённой — 409, операция не меняется', async () => {
      const partly = await issue();
      await ctx.post(`/debts/${partly.debtId}/payments`, { amount: 400, accountId: ctx.accountId });
      const closed = await issue();
      await ctx.post(`/debts/${closed.debtId}/payments`, {
        amount: 1000,
        accountId: ctx.accountId,
      });

      for (const [id, amount] of [
        [partly.recordId, 300],
        [partly.recordId, 400],
        [closed.recordId, 1500],
      ] as const) {
        expect((await edit(id, { amount })).status).toBe(409);
      }
      expect((await edit(partly.recordId, { amount: 500 })).status).toBe(200);
      expect(Number((await debtOf(partly.debtId)).remainingAmount)).toBe(100);
      expect((await edit(closed.recordId, { amount: 1000, description: 'Да' })).status).toBe(200);
      expect(await debtOf(closed.debtId)).toMatchObject({ isClosed: true });
    });

    it('открытого долга не удаляется ни поодиночке, ни пачкой', async () => {
      const { recordId } = await issue();

      expect((await remove(recordId)).status).toBe(400);
      expect(await bulkLocked(recordId)).toBe(true);
      const res = await bulk([recordId], { kind: 'delete' });
      expect(res.body).toMatchObject({ changed: 0, skipped: [{ reason: 'locked', count: 1 }] });
      expect(await recordOf(recordId)).not.toBeNull();
    });
  });

  describe('расход с участниками', () => {
    it('дата и счёт переезжают и у долгов', async () => {
      const { recordId, debtIds } = await split();

      const res = await edit(recordId, { date: NEW_DATE, accountId: ctx.secondAccountId });

      expect(res.status).toBe(200);
      for (const id of debtIds) {
        const debt = await debtOf(id);
        expect(debt.createdAt.toISOString()).toBe(NEW_DATE);
        expect(debt.accountId).toBe(ctx.secondAccountId);
      }
    });

    it('сумма не опускается ниже долей, описание и категория свободны', async () => {
      const { recordId } = await split();

      expect((await edit(recordId, { amount: 599.99 })).status).toBe(400);
      expect((await edit(recordId, { amount: 600 })).status).toBe(200);
      expect((await edit(recordId, { description: 'Обед', categoryId: 'food' })).status).toBe(200);
      expect(await balance()).toBe(START - 600);
    });

    it('оплата с двух счетов: в пределе обе части, убранная часть не уносит долги', async () => {
      const { recordId, debtIds } = await split(2, true);

      expect((await edit(recordId, { amount: 100 })).status).toBe(400);
      expect((await edit(recordId, { amount: 590, secondPart: null })).status).toBe(400);
      expect((await edit(recordId, { amount: 700, secondPart: null })).status).toBe(200);
      expect((await debtOf(debtIds[0])).sourceTransactionId).toBe(recordId);
    });

    it('расход, в котором доли уже больше суммы, можно исправить, но не ухудшить', async () => {
      const { recordId, debtIds } = await split();
      await ctx.patch(`/debts/${debtIds[0]}`, { totalAmount: 900 });

      expect((await edit(recordId, { description: 'Обед' })).status).toBe(200);
      expect((await edit(recordId, { amount: 1100 })).status).toBe(200);
      expect((await edit(recordId, { amount: 1050 })).status).toBe(400);
    });

    it('тип и валюта — 400', async () => {
      const { recordId } = await split();

      expect((await edit(recordId, { type: 'income', categoryId: 'salary' })).status).toBe(400);
      expect((await edit(recordId, { currency: 'USD' })).status).toBe(400);
    });

    it('с открытыми долгами не удаляется, с закрытыми — удаляется', async () => {
      const { recordId, debtIds } = await split(1);
      expect((await remove(recordId)).status).toBe(400);
      expect(await bulkLocked(recordId)).toBe(true);

      await ctx.post(`/debts/${debtIds[0]}/payments`, { amount: 300, accountId: ctx.accountId });

      expect((await remove(recordId)).status).toBe(204);
    });
  });

  describe('запись Расчёта', () => {
    const pay = async () => {
      const { debtId } = await issue();
      const res = await ctx.post(`/debts/${debtId}/payments`, {
        amount: 400,
        accountId: ctx.accountId,
      });
      return {
        debtId,
        paymentId: (res.body as { paymentTransactionId: string }).paymentTransactionId,
      };
    };

    it('деньги не правятся, описание правится, удаление отменяет расчёт', async () => {
      const { debtId, paymentId } = await pay();

      expect((await edit(paymentId, { amount: 500 })).status).toBe(400);
      expect((await edit(paymentId, { description: 'Вернул на карту' })).status).toBe(200);
      expect(await bulkLocked(paymentId)).toBe(true);
      expect((await remove(paymentId)).status).toBe(204);
      expect(Number((await debtOf(debtId)).remainingAmount)).toBe(1000);
    });

    it('платёж без settlement_id: сумма не правится, удаляется как обычная запись', async () => {
      const { debtId } = await issue();
      const paymentId = await seedTransaction(ctx, {
        type: 'income',
        categoryId: 'debt_return_to_me',
        amount: 100,
        isDebtRelated: true,
        debtId,
      });

      expect((await edit(paymentId, { amount: 500 })).status).toBe(400);
      expect(await bulkLocked(paymentId)).toBe(true);
      expect((await remove(paymentId)).status).toBe(204);
    });
  });

  it('обычную запись правят, удаляют и собирают в пачку без оглядки на долги', async () => {
    const id = await seedTransaction(ctx, { amount: 100 });
    await issue({ fee: 10 });

    expect(await bulkLocked(id)).toBe(false);
    expect((await edit(id, { amount: 50, currency: 'USD', type: 'income' })).status).toBe(200);
    expect((await remove(id)).status).toBe(204);
  });

  // Долги запираются раньше операции: правка комиссии ждёт платёж, а не затирает его остаток.
  it('правка комиссии ждёт занятый долг и не затирает платёж', async () => {
    const { debtId, feeId } = await issue({ fee: 10 });
    const runner = ctx.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query('UPDATE debts SET remaining_amount = 600 WHERE id = $1', [debtId]);

    const pending = edit(feeId!, { amount: 15 }).then((res) => res.status);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await runner.commitTransaction();
    await runner.release();

    expect(await pending).toBe(200);
    const debt = await debtOf(debtId);
    expect(Number(debt.remainingAmount)).toBe(600);
    expect(Number(debt.feeAmount)).toBe(15);
  });

  it('долг, появившийся после замка долгов, — повтор, а не тихое расхождение', async () => {
    const id = await seedTransaction(ctx, { amount: 1000 });
    const record = { id, paymentGroupId: null };

    const attempt = ctx.dataSource.transaction(async (manager) => {
      const debts = await ctx.app.get(LinkedRecordsService).lock(record, ctx.userId, manager);
      await created('/debts', {
        name: 'Долг от Друг',
        totalAmount: 300,
        remainingAmount: 300,
        debtType: 'given',
        currency: 'UZS',
        personName: 'Друг',
        sourceTransactionId: id,
      });
      await debts.remove();
    });

    await expect(attempt).rejects.toThrow('повторите');
  });
});
