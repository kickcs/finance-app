import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  setupDebtTestContext,
  balanceOf,
  createDebt,
  debtOf,
  INITIAL_BALANCE,
  type DebtTestContext,
} from './helpers/debt-test-db';
import { AdjustBalanceCommand } from '../src/modules/accounting/application/commands/adjust-balance/adjust-balance.command';
import { BulkImportCommand } from '../src/modules/accounting/application/commands/bulk-import/bulk-import.command';
import { CreateTransactionCommand } from '../src/modules/accounting/application/commands/create-transaction/create-transaction.command';
import { DeleteTransactionCommand } from '../src/modules/accounting/application/commands/delete-transaction/delete-transaction.command';
import { UpdateTransactionCommand } from '../src/modules/accounting/application/commands/update-transaction/update-transaction.command';
import { DeleteDebtCommand } from '../src/modules/debt/application/commands/delete-debt/delete-debt.command';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';

const DATE = new Date('2026-12-30T10:00:00.000Z');

describe('Остаток счёта при одновременных операциях', () => {
  let ctx: DebtTestContext;

  beforeAll(async () => {
    ctx = await setupDebtTestContext();
  });

  afterAll(async () => {
    await ctx.closeAndCleanup();
  });

  const expense = (amount: number) =>
    ctx.commandBus.execute<CreateTransactionCommand, { id: string }>(
      new CreateTransactionCommand(
        ctx.userId,
        ctx.accountId,
        'food',
        amount,
        'UZS',
        'expense',
        DATE,
      ),
    );

  const transfer = (from: string, to: string, amount: number) =>
    ctx.commandBus.execute<CreateTransactionCommand, { id: string }>(
      new CreateTransactionCommand(
        ctx.userId,
        from,
        'transfer',
        amount,
        'UZS',
        'transfer',
        DATE,
        undefined,
        false,
        to,
        amount,
        'UZS',
      ),
    );

  const update = (id: string, amount: number) =>
    ctx.commandBus.execute(new UpdateTransactionCommand(id, ctx.userId, { amount }));

  const remove = (id: string) =>
    ctx.commandBus.execute<DeleteTransactionCommand, void>(
      new DeleteTransactionCommand(id, ctx.userId),
    );

  /** Остаток, который следует из записей: с ним обязан совпасть сохранённый. */
  const expectedBalance = async (accountId: string) => {
    const rows = await ctx.dataSource
      .getRepository(TransactionOrmEntity)
      .find({ where: { userId: ctx.userId } });
    return rows.reduce((sum, row) => {
      const amount = Number(row.amount);
      if (row.toAccountId === accountId) return sum + Number(row.toAmount);
      if (row.accountId !== accountId) return sum;
      const credits =
        row.type === 'income' || (row.type === 'adjustment' && row.isDebtRelated === false);
      return credits ? sum + amount : sum - amount;
    }, INITIAL_BALANCE);
  };

  const expectBalancesMatchRecords = async () => {
    for (const id of [ctx.accountId, ctx.secondAccountId]) {
      expect(await balanceOf(ctx, id)).toBe(await expectedBalance(id));
    }
  };

  it('ни одно из параллельных списаний не теряется', async () => {
    await Promise.all([1_000, 20_200, 81_000, 500, 700].map(expense));

    await expectBalancesMatchRecords();
  });

  it('встречные переводы не блокируют друг друга', async () => {
    const { accountId, secondAccountId } = ctx;
    await Promise.all(
      [1, 2, 3, 4].flatMap((n) => [
        transfer(accountId, secondAccountId, n * 100),
        transfer(secondAccountId, accountId, n * 10),
      ]),
    );

    await expectBalancesMatchRecords();
  });

  it('повтор операции с тем же id списывает деньги один раз', async () => {
    const id = randomUUID();
    const send = () =>
      ctx.commandBus.execute<CreateTransactionCommand, { id: string }>(
        new CreateTransactionCommand(
          ctx.userId,
          ctx.accountId,
          'food',
          7_000,
          'UZS',
          'expense',
          DATE,
          undefined,
          false,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          false,
          undefined,
          undefined,
          id,
        ),
      );
    const before = await balanceOf(ctx, ctx.accountId);

    const results = await Promise.all([send(), send(), send()]);

    expect(results.map((result) => result.id)).toEqual([id, id, id]);
    expect(await balanceOf(ctx, ctx.accountId)).toBe(before - 7_000);
    await expectBalancesMatchRecords();
  });

  it('повторное удаление возвращает деньги один раз', async () => {
    const { id } = await expense(3_000);
    const before = await balanceOf(ctx, ctx.accountId);

    const results = await Promise.allSettled([remove(id), remove(id), remove(id)]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(2);
    for (const { reason } of rejected) expect(reason).toBeInstanceOf(NotFoundException);
    expect(await balanceOf(ctx, ctx.accountId)).toBe(before + 3_000);
  });

  it('параллельные правки одной операции сдвигают остаток от актуальной суммы', async () => {
    const { id } = await expense(1_000);

    await Promise.all([update(id, 2_000), update(id, 3_000), update(id, 5_000)]);

    await expectBalancesMatchRecords();
  });

  it('удаление обеих половин одной оплаты снимает её один раз', async () => {
    for (let round = 0; round < 5; round++) {
      const { id } = await ctx.commandBus.execute<CreateTransactionCommand, { id: string }>(
        new CreateTransactionCommand(
          ctx.userId,
          ctx.accountId,
          'food',
          600,
          'UZS',
          'expense',
          DATE,
          undefined,
          false,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          false,
          { accountId: ctx.secondAccountId, amount: 400 },
        ),
      );
      const row = await ctx.dataSource
        .getRepository(TransactionOrmEntity)
        .findOneByOrFail({ id, userId: ctx.userId });
      const pair = await ctx.dataSource
        .getRepository(TransactionOrmEntity)
        .findOneByOrFail({ paymentGroupId: row.paymentGroupId!, accountId: ctx.secondAccountId });

      const results = await Promise.allSettled([remove(id), remove(pair.id)]);

      const rejected = results.filter((result) => result.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(NotFoundException);
      await expectBalancesMatchRecords();
    }
  });

  it('удаление долга и правка его записи не блокируют друг друга', async () => {
    // Комиссия снимается последней, когда счёт уже заперт; сдвиг старта ловит этот момент.
    for (let delay = 0; delay < 12; delay++) {
      const debtId = await createDebt(ctx, { debtType: 'given', amount: 1_000, feeAmount: 10 });
      const { feeTransactionId } = await debtOf(ctx, debtId);

      const [removed, updated] = await Promise.allSettled([
        ctx.commandBus.execute(new DeleteDebtCommand(debtId, ctx.userId)),
        new Promise((resolve) => setTimeout(resolve, delay)).then(() =>
          update(feeTransactionId!, 20),
        ),
      ]);

      expect(removed.status).toBe('fulfilled');
      if (updated.status === 'rejected') expect(updated.reason).toBeInstanceOf(NotFoundException);
      await expectBalancesMatchRecords();
    }
  });

  it('корректировка и импорт файла не затирают соседние операции', async () => {
    await Promise.all([
      expense(150),
      ctx.commandBus.execute(
        new AdjustBalanceCommand(ctx.userId, ctx.accountId, 2_000_000, 'UZS', DATE),
      ),
      ctx.commandBus.execute(
        new BulkImportCommand(ctx.userId, [
          {
            note: null,
            date: DATE.toISOString(),
            categoryName: 'Импорт',
            accountName: 'Main Account',
            amount: -4_000,
            currency: 'UZS',
          },
        ]),
      ),
      expense(250),
    ]);

    await expectBalancesMatchRecords();
  });
});
