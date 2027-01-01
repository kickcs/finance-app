import { ThrottlerStorage, type ThrottlerStorageService } from '@nestjs/throttler';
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
  recorded?: {
    transaction: { id: string; type: string; settlementId: string | null } | null;
    debts: DebtResponseDto[];
    settlementId: string | null;
  };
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
    // Видов записи много, и за минуту файл делает больше запросов, чем разрешено одному клиенту.
    ctx.app.get<ThrottlerStorageService>(ThrottlerStorage).storage.clear();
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

  const openingPosition = (id: string) =>
    ctx.post('/transactions/opening-position', {
      id,
      accountId: ctx.accountId,
      currency: 'CG:RECORD-KEY-TEST',
      amount: 2,
      usdValue: 100,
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
    'начальная позиция': openingPosition,
  };
  type Kind = keyof typeof kinds;

  /** Встречные долги нового человека: 1000 должны вам, 400 должны вы. */
  const seedDebts = async () => {
    const personName = `Борис ${randomUUID()}`;
    const [given, taken] = [randomUUID(), randomUUID()];
    for (const [id, debtType, amount] of [
      [given, 'given', 1000],
      [taken, 'taken', 400],
    ] as const) {
      const res = await ctx.post('/debts/issue', {
        id,
        transactionId: null,
        debtType,
        personName,
        amount,
        currency: 'UZS',
        date: DATE,
      });
      expect(res.status).toBe(201);
    }
    return { personName, given, taken };
  };
  type Debts = Awaited<ReturnType<typeof seedDebts>>;

  const pay = (debts: Debts, id: string | undefined, over: object = {}) =>
    ctx.post(`/debts/${debts.given}/payments`, {
      id,
      amount: 300,
      accountId: ctx.accountId,
      date: DATE,
      ...over,
    });
  const closeAll = ({ given, taken }: Debts, id: string | undefined, over: object = {}) =>
    ctx.post('/debts/close-all', {
      id,
      debtIds: [given, taken],
      accountId: ctx.accountId,
      date: DATE,
      ...over,
    });
  const offset = ({ personName }: Debts, id: string | undefined) =>
    ctx.post('/debts/offset', { id, personName, currency: 'UZS' });

  const settlements = { платёж: pay, '«Вернул всё»': closeAll, зачёт: offset };
  type SettlementKind = keyof typeof settlements;
  const settlementKinds = Object.keys(settlements) as SettlementKind[];
  const plainKinds = Object.keys(kinds) as Kind[];
  const pairsOf = <A, B>(first: readonly A[], second: readonly B[]): [A, B][] =>
    first.flatMap((a) => second.map((b): [A, B] => [a, b]));

  const snapshot = async () => {
    const where = { userId: ctx.userId };
    return {
      records: await ctx.dataSource.getRepository(TransactionOrmEntity).count({ where }),
      debts: await ctx.dataSource.getRepository(DebtOrmEntity).count({ where }),
      remaining: await ctx.dataSource.getRepository(DebtOrmEntity).sum('remainingAmount', where),
      balance: await readBalance(ctx, ctx.accountId, 'UZS'),
      crypto: await readBalance(ctx, ctx.accountId, 'CG:RECORD-KEY-TEST'),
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
    ['начальная позиция', 'расход', 0],
    ['начальная позиция', 'расход с участниками', 0],
    ['начальная позиция', 'Долг с операцией', 0],
    ['расход', 'начальная позиция', 0],
    ['перевод', 'начальная позиция', 0],
    ['расход с участниками', 'начальная позиция', 1],
    ['Долг с операцией', 'начальная позиция', 1],
    ['Долг без операции', 'начальная позиция', 1],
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
    expect(recorded?.settlementId).toBeNull();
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
    ['начальная позиция', 'начальная позиция'],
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
    ['начальная позиция', 'расход'],
    ['начальная позиция', 'Долг без операции'],
  ];

  it.each(races)('%s и %s одновременно: записано что-то одно', async (first, second) => {
    for (let round = 0; round < 5; round++) {
      const key = randomUUID();
      const both = await Promise.all([kinds[first](key), kinds[second](key)]);

      expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
    }
  });

  it('начальная позиция дважды одновременно: записана одна', async () => {
    const key = randomUUID();

    const both = await Promise.all([openingPosition(key), openingPosition(key)]);

    expect(both.map((res) => res.status)).toEqual([201, 201]);
    expect(both.map((res) => (res.body as { id: string }).id)).toEqual([key, key]);
    expect(await snapshot()).toMatchObject({ records: 1, crypto: 2 });
  });

  describe('Расчёт', () => {
    it.each(pairsOf(settlementKinds, plainKinds))(
      'записан %s, повтор — %s: 409 с Расчётом',
      async (was, next) => {
        const [debts, key] = [await seedDebts(), randomUUID()];
        expect((await settlements[was](debts, key)).status).toBe(201);
        const before = await snapshot();

        const res = await kinds[next](key);

        expect(res.status).toBe(409);
        const { code, recorded } = res.body as RefusedBody;
        expect(code).toBe('ALREADY_RECORDED');
        expect(recorded?.settlementId).toBe(key);
        expect(await snapshot()).toEqual(before);
      },
    );

    it.each(pairsOf(plainKinds, settlementKinds))(
      'записан %s, повтор — %s: 409 с записанным',
      async (was, next) => {
        const [debts, key] = [await seedDebts(), randomUUID()];
        expect((await kinds[was](key)).status).toBe(201);
        const before = await snapshot();

        const res = await settlements[next](debts, key);

        expect(res.status).toBe(409);
        const { code, recorded } = res.body as RefusedBody;
        expect(code).toBe('ALREADY_RECORDED');
        expect(recorded?.transaction?.id ?? null).toBe(was === 'Долг без операции' ? null : key);
        expect(recorded?.settlementId).toBeNull();
        expect(await snapshot()).toEqual(before);
      },
    );

    it.each(pairsOf(settlementKinds, settlementKinds))(
      'записан %s, повтор — %s: 409, второго Расчёта нет',
      async (was, next) => {
        const [debts, key] = [await seedDebts(), randomUUID()];
        expect((await settlements[was](debts, key)).status).toBe(201);
        const before = await snapshot();

        const res = await settlements[next](debts, key);

        expect(res.status).toBe(409);
        expect((res.body as RefusedBody).recorded?.settlementId).toBe(key);
        expect(await snapshot()).toEqual(before);
      },
    );

    it.each(pairsOf(settlementKinds, [...plainKinds, ...settlementKinds]))(
      '%s и %s одновременно: записано что-то одно',
      async (first, second) => {
        for (let round = 0; round < 3; round++) {
          const [debts, key] = [await seedDebts(), randomUUID()];
          const both = await Promise.all([
            settlements[first](debts, key),
            second in kinds
              ? kinds[second as Kind](key)
              : settlements[second as SettlementKind](debts, key),
          ]);

          expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
          const refused = both.find((res) => res.status === 409)?.body as RefusedBody;
          expect(refused.code).toBe('ALREADY_RECORDED');
        }
      },
    );

    it('ответ несёт главную запись и Долги в нынешнем состоянии', async () => {
      const [debts, key] = [await seedDebts(), randomUUID()];
      const paid = await closeAll(debts, key, {
        paymentAmount: 650,
        excessCategoryId: 'other_income',
      });
      const { paymentTransactionIds } = paid.body as { paymentTransactionIds: string[] };

      const { recorded } = (await kinds['доход'](key)).body as RefusedBody;

      expect(recorded?.transaction).toMatchObject({
        id: paymentTransactionIds[0],
        amount: 600,
        settlementId: key,
      });
      expect(new Set(recorded?.debts.map((debt) => debt.id))).toEqual(
        new Set([debts.given, debts.taken]),
      );
      expect(recorded?.debts.every((debt) => debt.isClosed)).toBe(true);
    });

    it.each([
      ['зачёт', (debts: Debts, key: string) => offset(debts, key)],
      ['прощение', (debts, key) => pay(debts, key, { amount: 0, forgiveRemainder: true })],
      ['отработка', (debts, key) => pay(debts, key, { settleWithWork: true })],
    ] as [string, (debts: Debts, key: string) => ReturnType<typeof pay>][])(
      '%s без движения денег: записанной операции в ответе нет',
      async (_, settle) => {
        const [debts, key] = [await seedDebts(), randomUUID()];
        expect((await settle(debts, key)).status).toBe(201);

        const { recorded } = (await settle(debts, key)).body as RefusedBody;

        expect(recorded).toMatchObject({ transaction: null, settlementId: key });
        expect(recorded?.debts.map((debt) => debt.id)).toContain(debts.given);
      },
    );

    it('отменённый Расчёт освобождает ключ', async () => {
      const [debts, key] = [await seedDebts(), randomUUID()];
      const before = await snapshot();
      await closeAll(debts, key);
      const paid = await snapshot();

      expect((await ctx.post(`/debts/settlements/${key}/reverse`, {})).status).toBe(204);
      expect(await snapshot()).toEqual(before);

      expect((await closeAll(debts, key)).status).toBe(201);
      expect(await snapshot()).toEqual(paid);
    });

    it('без ключа два платежа — это два платежа', async () => {
      const debts = await seedDebts();

      const both = [await pay(debts, undefined), await pay(debts, undefined)];

      expect(both.map((res) => res.status)).toEqual([201, 201]);
      expect(await readBalance(ctx, ctx.accountId, 'UZS')).toBe(START + 600);
    });

    it('чужой Расчёт под этим ключом не раскрывается', async () => {
      const { userId } = await createOtherUser(ctx);
      const [debts, key] = [await seedDebts(), randomUUID()];
      await pay(debts, key);
      await ctx.dataSource
        .getRepository(TransactionOrmEntity)
        .update({ settlementId: key }, { userId });

      const answers = [
        ...(await Promise.all(plainKinds.map((kind) => kinds[kind](key)))),
        ...(await Promise.all(settlementKinds.map((kind) => settlements[kind](debts, key)))),
      ];

      for (const res of answers) {
        expect(res.status).toBe(409);
        expect(res.body).not.toHaveProperty('recorded');
      }
    });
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
