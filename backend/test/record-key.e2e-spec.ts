import { randomUUID } from 'crypto';
import {
  setupHistoryTestContext,
  createOtherUser,
  seedBalance,
  readBalance,
  type HistoryTestContext,
} from './helpers/history-test-db';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import { DebtOrmEntity } from '../src/modules/debt/infrastructure/persistence/typeorm/debt.orm-entity';
import type { DebtResponseDto } from '../src/modules/debt/application/mappers/debt-response.mapper';

const DATE = '2026-12-10T12:00:00.000Z';
const START = 1_000_000;

interface RefusedBody {
  code?: string;
  message: string;
  recorded?: { transaction: { id: string; type: string } | null; debts: DebtResponseDto[] };
}

/** Ответ потерялся, вид записи сменили, ключ остался прежним: второй записи быть не должно. */
describe('Один ключ на все виды записи', () => {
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

  const operation = (type: 'expense' | 'income' | 'transfer') => (id: string) =>
    ctx.post('/transactions', {
      id,
      accountId: ctx.accountId,
      categoryId: type === 'transfer' ? 'transfer' : 'cafe',
      amount: 1000,
      currency: 'UZS',
      type,
      date: DATE,
      ...(type === 'transfer' ? { toAccountId: ctx.secondAccountId } : {}),
    });
  const split = (participants: object[]) => (id: string) =>
    ctx.post('/debts/split', {
      transaction: {
        id,
        accountId: ctx.accountId,
        categoryId: 'cafe',
        amount: 1000,
        currency: 'UZS',
        date: DATE,
      },
      participants,
    });
  const issue = (movesMoney: boolean) => (id: string) =>
    ctx.post('/debts/issue', {
      id,
      transactionId: movesMoney ? id : null,
      debtType: 'taken',
      personName: 'Аня',
      amount: 1000,
      currency: 'UZS',
      accountId: ctx.accountId,
      date: DATE,
    });

  const kinds = {
    расход: operation('expense'),
    доход: operation('income'),
    перевод: operation('transfer'),
    'расход с участниками': split([{ personName: 'Аня', amount: 300 }]),
    'расход без участников': split([]),
    'Долг с операцией': issue(true),
    'Долг без операции': issue(false),
  };
  type Kind = keyof typeof kinds;

  const snapshot = async () => {
    const where = { userId: ctx.userId };
    return {
      records: await ctx.dataSource.getRepository(TransactionOrmEntity).count({ where }),
      debts: await ctx.dataSource.getRepository(DebtOrmEntity).count({ where }),
      balance: await readBalance(ctx, ctx.accountId, 'UZS'),
      second: await readBalance(ctx, ctx.secondAccountId, 'UZS'),
    };
  };

  const conflicts: [recorded: Kind, next: Kind, debts: number][] = [
    ['расход', 'Долг с операцией', 0],
    ['расход', 'Долг без операции', 0],
    ['расход', 'расход с участниками', 0],
    ['доход', 'Долг с операцией', 0],
    ['доход', 'расход без участников', 0],
    ['доход', 'расход с участниками', 0],
    ['перевод', 'расход без участников', 0],
    ['расход с участниками', 'расход', 1],
    ['расход с участниками', 'Долг с операцией', 1],
    ['расход с участниками', 'Долг без операции', 1],
    ['Долг с операцией', 'расход', 1],
    ['Долг с операцией', 'доход', 1],
    ['Долг с операцией', 'расход без участников', 1],
    ['Долг с операцией', 'расход с участниками', 1],
    ['Долг без операции', 'расход', 1],
    ['Долг без операции', 'доход', 1],
    ['Долг без операции', 'перевод', 1],
    ['Долг без операции', 'расход без участников', 1],
    ['Долг без операции', 'расход с участниками', 1],
  ];

  it.each(conflicts)('записан %s, повтор — %s: 409 с записанным', async (was, next, debts) => {
    const key = randomUUID();
    expect((await kinds[was](key)).status).toBe(201);
    const before = await snapshot();

    const res = await kinds[next](key);

    expect(res.status).toBe(409);
    const { code, message, recorded } = res.body as RefusedBody;
    expect(code).toBe('ALREADY_RECORDED');
    expect(message).toBe('Эта запись уже сделана в другом виде');
    expect(recorded?.transaction?.id ?? null).toBe(was === 'Долг без операции' ? null : key);
    expect(recorded?.debts.map((debt) => debt.personName)).toEqual(Array(debts).fill('Аня'));
    expect(await snapshot()).toEqual(before);
  });

  const repeats: [recorded: Kind, next: Kind][] = [
    ['расход', 'доход'],
    ['расход', 'перевод'],
    ['расход', 'расход без участников'],
    ['расход без участников', 'расход'],
    ['расход с участниками', 'расход без участников'],
    ['Долг без операции', 'Долг с операцией'],
    ['Долг с операцией', 'Долг без операции'],
  ];

  it.each(repeats)('записан %s, повтор — %s: 201 с записанным', async (was, next) => {
    const key = randomUUID();
    await kinds[was](key);
    const before = await snapshot();

    expect((await kinds[next](key)).status).toBe(201);
    expect(await snapshot()).toEqual(before);
  });

  const races: [Kind, Kind][] = [
    ['расход', 'Долг без операции'],
    ['расход', 'Долг с операцией'],
    ['расход', 'расход с участниками'],
    ['расход с участниками', 'Долг без операции'],
  ];

  it.each(races)('%s и %s одновременно: записано что-то одно', async (first, second) => {
    for (let round = 0; round < 5; round++) {
      const key = randomUUID();
      const both = await Promise.all([kinds[first](key), kinds[second](key)]);

      expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it('прежний клиент привязывает операцию к Долгу сам: повтор отвечает записанным', async () => {
    const debtId = randomUUID();
    await issue(false)(debtId);
    const payment = {
      id: randomUUID(),
      accountId: ctx.accountId,
      categoryId: 'debt_return_from_me',
      amount: 100,
      currency: 'UZS',
      type: 'expense',
      date: DATE,
      isDebtRelated: true,
      debtId,
    };

    const first = await ctx.post('/transactions', payment);
    const again = await ctx.post('/transactions', payment);

    expect([first.status, again.status]).toEqual([201, 201]);
    expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(START - 100);
  });

  it('чужая запись под этим ключом не раскрывается', async () => {
    const { userId } = await createOtherUser(ctx);
    const [withRecord, withDebt] = [randomUUID(), randomUUID()];
    await kinds['расход'](withRecord);
    await kinds['Долг без операции'](withDebt);
    await ctx.dataSource.getRepository(TransactionOrmEntity).update({ id: withRecord }, { userId });
    await ctx.dataSource.getRepository(DebtOrmEntity).update({ id: withDebt }, { userId });

    for (const key of [withRecord, withDebt]) {
      for (const kind of ['доход', 'расход с участниками', 'Долг без операции'] as const) {
        const res = await kinds[kind](key);
        expect(res.status).toBe(409);
        expect(res.body).not.toHaveProperty('recorded');
      }
    }
  });
});
