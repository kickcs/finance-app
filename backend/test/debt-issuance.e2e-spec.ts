import { randomUUID } from 'crypto';
import {
  setupHistoryTestContext,
  createOtherUser,
  seedBalance,
  readBalance,
  type HistoryTestContext,
} from './helpers/history-test-db';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import { AccountOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/account.orm-entity';
import { DebtOrmEntity } from '../src/modules/debt/infrastructure/persistence/typeorm/debt.orm-entity';
import { DEBT_REPOSITORY, type IDebtRepository } from '../src/modules/debt/domain/repositories';
import type { DebtResponseDto } from '../src/modules/debt/application/mappers/debt-response.mapper';

const DATE = '2026-12-10T12:00:00.000Z';
const NEW_DATE = '2026-12-05T09:30:00.000Z';
const START = 1_000_000;

interface RecordBody {
  id: string;
  accountId: string;
  categoryId: string;
  amount: number;
  type: string;
  description: string | null;
  date: string;
  isDebtRelated: boolean;
  debtId: string | null;
  paymentSibling: { id: string; accountId: string; amount: number } | null;
}
interface IssuedBody {
  debt: DebtResponseDto;
  transaction: RecordBody | null;
}
interface SplitBody {
  transaction: RecordBody;
  debts: DebtResponseDto[];
}

/** Выдача, правка и разделение Долга: один запрос — одна транзакция БД. */
describe('Выдача и правка Долга', () => {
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

  afterEach(() => jest.restoreAllMocks());

  const records = () =>
    ctx.dataSource.getRepository(TransactionOrmEntity).find({ where: { userId: ctx.userId } });
  const debts = () =>
    ctx.dataSource.getRepository(DebtOrmEntity).find({ where: { userId: ctx.userId } });
  const debtOf = (id: string) =>
    ctx.dataSource.getRepository(DebtOrmEntity).findOneOrFail({ where: { id } });
  const recordOf = (id: string | null) =>
    ctx.dataSource.getRepository(TransactionOrmEntity).findOneOrFail({ where: { id: id! } });
  const balance = (accountId = ctx.accountId) => readBalance(ctx, accountId, 'UZS');

  const foreignUser = async () => (await createOtherUser(ctx)).userId;

  const expectNothingWritten = async () => {
    expect(await records()).toHaveLength(0);
    expect(await debts()).toHaveLength(0);
    expect(await balance()).toBe(START);
    expect(await balance(ctx.secondAccountId)).toBe(START);
  };

  /** Запись Долга падает на `nth`-м сохранении — как при обрыве посередине. */
  const failDebtSave = (nth: number) => {
    const repository = ctx.app.get<IDebtRepository>(DEBT_REPOSITORY, { strict: false });
    const save = repository.save.bind(repository);
    let calls = 0;
    jest
      .spyOn(repository, 'save')
      .mockImplementation((...args) =>
        ++calls === nth ? Promise.reject(new Error('обрыв')) : save(...args),
      );
  };

  const issueBody = (over: object = {}) => ({
    id: randomUUID(),
    transactionId: randomUUID(),
    debtType: 'given',
    personName: 'Иван',
    amount: 1000,
    currency: 'UZS',
    accountId: ctx.accountId,
    date: DATE,
    ...over,
  });
  const issue = async (over: object = {}): Promise<IssuedBody> => {
    const res = await ctx.post('/debts/issue', issueBody(over));
    expect(res.status).toBe(201);
    return res.body as IssuedBody;
  };

  const splitBody = (over: { transaction?: object; participants?: object[] } = {}) => ({
    transaction: {
      id: randomUUID(),
      accountId: ctx.accountId,
      categoryId: 'cafe',
      amount: 1000,
      currency: 'UZS',
      date: DATE,
      description: 'Обед',
      ...over.transaction,
    },
    participants: over.participants ?? [
      { personName: 'Иван', amount: 300 },
      { personName: 'Пётр', amount: 200 },
    ],
  });
  const split = async (over: Parameters<typeof splitBody>[0] = {}): Promise<SplitBody> => {
    const res = await ctx.post('/debts/split', splitBody(over));
    expect(res.status).toBe(201);
    return res.body as SplitBody;
  };
  const changeSplit = (id: string, body: object) => ctx.patch(`/debts/split/${id}`, body);
  const editDebt = (id: string, body: object) => ctx.patch(`/debts/${id}`, body);
  const pay = (id: string, amount: number) =>
    ctx.post(`/debts/${id}/payments`, { amount, accountId: ctx.accountId, date: DATE });

  describe('выдача', () => {
    it('пишет Долг, операцию и комиссию одним запросом, привязанными друг к другу', async () => {
      const body = issueBody({ feeAmount: 15, description: '  ', nextPaymentDate: '2027-01-10' });

      const res = await ctx.post('/debts/issue', body);

      expect(res.status).toBe(201);
      const { debt, transaction } = res.body as IssuedBody;
      expect(debt).toMatchObject({
        id: body.id,
        name: 'Долг от Иван',
        personName: 'Иван',
        totalAmount: 1000,
        remainingAmount: 1000,
        transactionId: body.transactionId,
        feeAmount: 15,
        description: null,
        createdAt: DATE,
      });
      expect(debt.nextPaymentDate).toContain('2027-01-10');
      expect(transaction).toMatchObject({
        id: body.transactionId,
        debtId: body.id,
        isDebtRelated: true,
        type: 'expense',
        categoryId: 'debt_given',
        description: 'Дал в долг: Иван',
        date: DATE,
      });
      const fee = await recordOf(debt.feeTransactionId);
      expect(fee).toMatchObject({ categoryId: 'commission', debtId: null, isDebtRelated: false });
      expect(fee.date.toISOString()).toBe(DATE);
      expect(await balance()).toBe(START - 1015);
    });

    it('взятый в долг приходит на счёт; своё имя и описание сохраняются', async () => {
      const { debt, transaction } = await issue({
        debtType: 'taken',
        name: 'Чек: Korzinka',
        description: 'на ремонт',
        isPrivate: true,
      });

      expect(debt).toMatchObject({
        name: 'Чек: Korzinka',
        description: 'на ремонт',
        isPrivate: true,
      });
      expect(transaction).toMatchObject({
        type: 'income',
        categoryId: 'debt_taken',
        description: 'на ремонт',
      });
      expect(await balance()).toBe(START + 1000);
    });

    it('без операции деньги не двигаются, а комиссию списывать не с чего — 400', async () => {
      const { debt, transaction } = await issue({ transactionId: null, accountId: undefined });

      expect(transaction).toBeNull();
      expect(debt).toMatchObject({ transactionId: null, accountId: null, createdAt: DATE });
      expect(await balance()).toBe(START);

      const refused = await ctx.post(
        '/debts/issue',
        issueBody({ transactionId: null, feeAmount: 10 }),
      );
      expect(refused.status).toBe(400);
      expect(await debts()).toHaveLength(1);
    });

    it('повтор с тем же id отвечает записанным и ничего не пишет', async () => {
      const body = issueBody({ feeAmount: 15 });
      const first = await ctx.post('/debts/issue', body);
      await pay(body.id, 100);

      const again = await ctx.post('/debts/issue', body);

      expect(again.status).toBe(201);
      const { debt, transaction } = again.body as IssuedBody;
      expect(debt.id).toBe((first.body as IssuedBody).debt.id);
      expect(debt.remainingAmount).toBe(900);
      expect(transaction?.id).toBe(body.transactionId);
      expect(await debts()).toHaveLength(1);
      expect(await balance()).toBe(START - 1015 + 100);
    });

    it('два одновременных запроса с одним id пишут один раз', async () => {
      const body = issueBody({ feeAmount: 15 });

      const both = await Promise.all([
        ctx.post('/debts/issue', body),
        ctx.post('/debts/issue', body),
      ]);

      expect(both.map((res) => res.status)).toEqual([201, 201]);
      expect(await debts()).toHaveLength(1);
      expect(await records()).toHaveLength(2);
      expect(await balance()).toBe(START - 1015);
    });

    it('обрыв на Долге не оставляет операцию без него, повтор доводит до конца', async () => {
      const body = issueBody({ feeAmount: 15 });
      failDebtSave(1);

      expect((await ctx.post('/debts/issue', body)).status).toBe(500);
      await expectNothingWritten();

      expect((await ctx.post('/debts/issue', body)).status).toBe(201);
      expect(await balance()).toBe(START - 1015);
    });

    it('отказы: нет счёта, криптовалюта, чужой счёт, пустое имя', async () => {
      const refused: [object, number][] = [
        [{ accountId: undefined }, 400],
        [{ currency: 'BTC.BITCOIN' }, 400],
        [{ accountId: randomUUID() }, 404],
        [{ accountId: randomUUID(), transactionId: null }, 404],
        [{ personName: '  ' }, 400],
        [{ amount: 0 }, 400],
      ];
      for (const [over, status] of refused) {
        expect((await ctx.post('/debts/issue', issueBody(over))).status).toBe(status);
      }
      await expectNothingWritten();
    });

    it('id операции, за которой нет этого долга, — 409', async () => {
      const { transaction } = await split({ participants: [] });

      const res = await ctx.post('/debts/issue', issueBody({ transactionId: transaction.id }));

      expect(res.status).toBe(409);
      expect(await debts()).toHaveLength(0);
    });
  });

  describe('раздельный расход', () => {
    it('пишет расход и долги участников: счёт и дата — операции', async () => {
      const body = splitBody({
        participants: [
          { personName: 'Иван', amount: 300 },
          { personName: 'Пётр', amount: 700, name: 'Чек: Korzinka' },
        ],
      });

      const res = await ctx.post('/debts/split', body);

      expect(res.status).toBe(201);
      const { transaction, debts: shares } = res.body as SplitBody;
      expect(transaction).toMatchObject({ id: body.transaction.id, type: 'expense', amount: 1000 });
      expect(shares).toMatchObject([
        { personName: 'Иван', name: 'Долг от Иван', totalAmount: 300, debtType: 'given' },
        { personName: 'Пётр', name: 'Чек: Korzinka', totalAmount: 700, debtType: 'given' },
      ]);
      for (const debt of shares) {
        expect(debt).toMatchObject({
          sourceTransactionId: transaction.id,
          transactionId: null,
          accountId: ctx.accountId,
          createdAt: DATE,
        });
      }
      expect(await balance()).toBe(START - 1000);
    });

    it('доли укладываются в обе части оплаты, но не больше', async () => {
      const paidFromTwo = {
        amount: 600,
        secondPart: { accountId: ctx.secondAccountId, amount: 400 },
      };
      const over = await ctx.post(
        '/debts/split',
        splitBody({
          transaction: paidFromTwo,
          participants: [{ personName: 'Иван', amount: 1000.01 }],
        }),
      );
      expect(over.status).toBe(400);
      await expectNothingWritten();

      const { transaction, debts: shares } = await split({
        transaction: paidFromTwo,
        participants: [{ personName: 'Иван', amount: 1000 }],
      });

      expect(shares).toHaveLength(1);
      expect(transaction.paymentSibling?.amount).toBe(400);
      expect(await balance()).toBe(START - 600);
      expect(await balance(ctx.secondAccountId)).toBe(START - 400);
    });

    it('без участников — обычный расход', async () => {
      const { debts: shares } = await split({ participants: [] });

      expect(shares).toEqual([]);
      expect(await balance()).toBe(START - 1000);
    });

    it('криптовалюту и служебную категорию разделить нельзя', async () => {
      for (const transaction of [{ currency: 'BTC.BITCOIN' }, { categoryId: 'debt_given' }]) {
        expect((await ctx.post('/debts/split', splitBody({ transaction }))).status).toBe(400);
      }
      await expectNothingWritten();
    });

    it('повтор, в том числе одновременный, пишет один раз', async () => {
      const body = splitBody();

      const both = await Promise.all([
        ctx.post('/debts/split', body),
        ctx.post('/debts/split', body),
      ]);
      const again = await ctx.post('/debts/split', body);

      expect([...both, again].map((res) => res.status)).toEqual([201, 201, 201]);
      expect((again.body as SplitBody).debts).toHaveLength(2);
      expect(await debts()).toHaveLength(2);
      expect(await balance()).toBe(START - 1000);
    });

    it('операция уже записана без участников — 409, а не молчаливая потеря долгов', async () => {
      const body = splitBody({ participants: [] });
      await ctx.post('/debts/split', body);

      const res = await ctx.post('/debts/split', {
        ...body,
        participants: [{ personName: 'Иван', amount: 300 }],
      });

      expect(res.status).toBe(409);
      expect(await debts()).toHaveLength(0);
    });

    it('обрыв на втором участнике не оставляет ни расхода, ни первого долга', async () => {
      const body = splitBody();
      failDebtSave(2);

      expect((await ctx.post('/debts/split', body)).status).toBe(500);
      await expectNothingWritten();

      expect((await ctx.post('/debts/split', body)).status).toBe(201);
      expect(await debts()).toHaveLength(2);
    });
  });

  describe('правка раздельного расхода', () => {
    it('меняет расход и состав участников одним запросом', async () => {
      const { transaction, debts: shares } = await split();
      const [ivan, petr] = shares;

      const res = await changeSplit(transaction.id, {
        transaction: { amount: 2000, accountId: ctx.secondAccountId, date: NEW_DATE },
        update: [{ debtId: ivan.id, personName: 'Иван П.', amount: 900 }],
        add: [{ id: randomUUID(), personName: 'Анна', amount: 1100 }],
        remove: [petr.id],
      });

      expect(res.status).toBe(200);
      const body = res.body as SplitBody;
      expect(body.transaction).toMatchObject({ amount: 2000, date: NEW_DATE });
      const people = new Map(body.debts.map((debt) => [debt.personName, debt]));
      expect([...people.keys()].sort()).toEqual(['Анна', 'Иван П.']);
      expect(people.get('Иван П.')).toMatchObject({
        id: ivan.id,
        name: 'Долг от Иван П.',
        totalAmount: 900,
        remainingAmount: 900,
      });
      for (const debt of body.debts) {
        expect(debt).toMatchObject({
          accountId: ctx.secondAccountId,
          createdAt: NEW_DATE,
          sourceTransactionId: transaction.id,
        });
      }
      expect(await balance()).toBe(START);
      expect(await balance(ctx.secondAccountId)).toBe(START - 2000);
    });

    it('последний участник уходит, расход остаётся; его комиссия возвращается', async () => {
      const { transaction, debts: shares } = await split({
        participants: [{ personName: 'Иван', amount: 300 }],
      });
      expect((await editDebt(shares[0].id, { feeAmount: 7 })).status).toBe(200);

      const res = await changeSplit(transaction.id, { remove: [shares[0].id] });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ transaction: { id: transaction.id }, debts: [] });
      expect(await debts()).toHaveLength(0);
      expect(await records()).toHaveLength(1);
      expect(await balance()).toBe(START - 1000);
    });

    it('замена единственного участника чека сохраняет расход и имя «Чек: …»', async () => {
      const { transaction, debts: shares } = await split({
        participants: [{ personName: 'Иван', amount: 300, name: 'Чек: Korzinka' }],
      });
      const renamed = await changeSplit(transaction.id, {
        update: [{ debtId: shares[0].id, personName: 'Ваня' }],
      });
      expect((renamed.body as SplitBody).debts[0]).toMatchObject({
        personName: 'Ваня',
        name: 'Чек: Korzinka',
      });

      const res = await changeSplit(transaction.id, {
        remove: [shares[0].id],
        add: [{ id: randomUUID(), personName: 'Пётр', amount: 500 }],
      });

      expect((res.body as SplitBody).debts).toMatchObject([
        { personName: 'Пётр', name: 'Чек: Korzinka', totalAmount: 500, createdAt: DATE },
      ]);
      expect(await balance()).toBe(START - 1000);
    });

    it('повтор той же правки ничего не меняет', async () => {
      const { transaction, debts: shares } = await split();
      const body = {
        transaction: { amount: 1500 },
        update: [{ debtId: shares[0].id, amount: 400 }],
        add: [{ id: randomUUID(), personName: 'Анна', amount: 100 }],
        remove: [shares[1].id],
      };

      const both = await Promise.all([
        changeSplit(transaction.id, body),
        changeSplit(transaction.id, body),
      ]);
      const again = await changeSplit(transaction.id, body);

      expect([...both, again].map((res) => res.status)).toEqual([200, 200, 200]);
      expect((again.body as SplitBody).debts.map((debt) => debt.totalAmount).sort()).toEqual([
        100, 400,
      ]);
      expect(await balance()).toBe(START - 1500);
    });

    it('обычный расход делится впервые, в том числе по второй части оплаты', async () => {
      const { transaction } = await split({
        transaction: { amount: 600, secondPart: { accountId: ctx.secondAccountId, amount: 400 } },
        participants: [],
      });

      const res = await changeSplit(transaction.paymentSibling!.id, {
        add: [{ id: randomUUID(), personName: 'Иван', amount: 1000 }],
      });
      const over = await changeSplit(transaction.id, {
        add: [{ id: randomUUID(), personName: 'Пётр', amount: 1 }],
      });

      expect(res.status).toBe(200);
      expect((res.body as SplitBody).debts).toMatchObject([
        { name: 'Долг от Иван', accountId: ctx.secondAccountId, createdAt: DATE },
      ]);
      expect(over.status).toBe(400);
      expect(await debts()).toHaveLength(1);
    });

    describe('расход оплачен с двух счетов', () => {
      const twoAccounts = async () => {
        const { transaction, debts: shares } = await split({
          transaction: { amount: 600, secondPart: { accountId: ctx.secondAccountId, amount: 400 } },
          participants: [{ personName: 'Иван', amount: 300 }],
        });
        const [first, second] = [transaction.id, transaction.paymentSibling!.id];
        const petr = randomUUID();
        const added = await changeSplit(second, {
          add: [{ id: petr, personName: 'Пётр', amount: 200 }],
        });
        expect(added.status).toBe(200);
        return { first, second, ivan: shares[0].id, petr };
      };
      /** Так долги уже лежат в базе: участники одного расхода на разных его частях. */
      const onBothParts = async () => {
        const ids = await twoAccounts();
        const debtsRepository = ctx.dataSource.getRepository(DebtOrmEntity);
        await debtsRepository.update({ id: ids.ivan }, { sourceTransactionId: ids.first });
        await debtsRepository.update({ id: ids.petr }, { sourceTransactionId: ids.second });
        return ids;
      };
      const expectExpenseKept = async () => {
        expect(await records()).toHaveLength(2);
        expect(await balance()).toBe(START - 600);
        expect(await balance(ctx.secondAccountId)).toBe(START - 400);
      };

      it('новый участник встаёт на ту же часть, что и остальные', async () => {
        const { first, petr } = await twoAccounts();

        expect(await debtOf(petr)).toMatchObject({
          sourceTransactionId: first,
          accountId: ctx.accountId,
        });
      });

      it('удаление долга уносит расход только вместе с последним участником', async () => {
        const { ivan, petr } = await onBothParts();

        expect((await ctx.delete(`/debts/${ivan}`)).status).toBe(204);
        await expectExpenseKept();

        expect((await ctx.delete(`/debts/${petr}`)).status).toBe(204);
        await expectNothingWritten();
      });

      it('участники снимаются с любой части, расход остаётся', async () => {
        const { first, second, ivan, petr } = await onBothParts();

        const left = await changeSplit(second, { remove: [ivan] });
        expect((left.body as SplitBody).debts).toMatchObject([{ id: petr }]);
        expect((await changeSplit(first, { remove: [petr] })).status).toBe(200);

        expect(await debts()).toHaveLength(0);
        await expectExpenseKept();
      });
    });

    it('доли больше расхода — 400, и ни одна часть правки не записана', async () => {
      const { transaction, debts: shares } = await split();

      const res = await changeSplit(transaction.id, {
        transaction: { amount: 900, description: 'Новое' },
        add: [{ id: randomUUID(), personName: 'Анна', amount: 701 }],
        remove: [shares[1].id],
      });

      expect(res.status).toBe(400);
      expect(await recordOf(transaction.id)).toMatchObject({ description: 'Обед' });
      expect((await debts()).map((debt) => debt.id).sort()).toEqual(
        shares.map((debt) => debt.id).sort(),
      );
      expect(await balance()).toBe(START - 1000);
    });

    it('обрыв на новом участнике откатывает и снятие прежнего', async () => {
      const { transaction, debts: shares } = await split();
      failDebtSave(1);

      const res = await changeSplit(transaction.id, {
        add: [{ id: randomUUID(), personName: 'Анна', amount: 100 }],
        remove: [shares[1].id],
      });

      expect(res.status).toBe(500);
      expect(await debts()).toHaveLength(2);
    });

    it('участника с платежами не меняют и не убирают, но правка без изменений проходит', async () => {
      const { transaction, debts: shares } = await split();
      expect((await pay(shares[0].id, 50)).status).toBe(201);

      for (const body of [
        { remove: [shares[0].id] },
        { update: [{ debtId: shares[0].id, amount: 100 }] },
        { update: [{ debtId: shares[0].id, personName: 'Ваня' }] },
      ]) {
        const res = await changeSplit(transaction.id, body);
        expect(res.status).toBe(409);
        expect((res.body as { message: string }).message).toContain('Иван');
      }

      const same = await changeSplit(transaction.id, {
        update: [{ debtId: shares[0].id, personName: 'Иван', amount: 300 }],
        add: [{ id: randomUUID(), personName: 'Анна', amount: 100 }],
      });
      expect(same.status).toBe(200);
      expect(Number((await debtOf(shares[0].id)).remainingAmount)).toBe(250);
    });

    it('платёж и снятие участника одновременно: проходит что-то одно', async () => {
      const { transaction, debts: shares } = await split();

      const [paid, removed] = await Promise.all([
        pay(shares[0].id, 300),
        changeSplit(transaction.id, { remove: [shares[0].id] }),
      ]);

      const left = (await debts()).some((debt) => debt.id === shares[0].id);
      expect(left).toBe(paid.status === 201);
      expect(removed.status).toBe(left ? 409 : 200);
      expect(await balance()).toBe(START - 1000 + (left ? 300 : 0));
    });

    it('делится только обычный расход', async () => {
      const { debt, transaction } = await issue({ feeAmount: 5 });
      const paid = await pay(debt.id, 100);
      const income = await ctx.post('/transactions', {
        accountId: ctx.accountId,
        categoryId: 'salary',
        amount: 1000,
        currency: 'UZS',
        type: 'income',
        date: DATE,
      });
      const transfer = await ctx.post('/transactions', {
        accountId: ctx.accountId,
        toAccountId: ctx.secondAccountId,
        categoryId: 'transfer',
        amount: 1000,
        currency: 'UZS',
        type: 'transfer',
        date: DATE,
      });
      const add = [{ id: randomUUID(), personName: 'Анна', amount: 1 }];

      for (const id of [
        transaction!.id,
        debt.feeTransactionId!,
        (paid.body as { paymentTransactionId: string }).paymentTransactionId,
        (income.body as RecordBody).id,
        (transfer.body as RecordBody).id,
      ]) {
        expect((await changeSplit(id, { add })).status).toBe(400);
      }
      expect(await debts()).toHaveLength(1);

      const turned = await changeSplit((income.body as RecordBody).id, {
        transaction: { type: 'expense', categoryId: 'cafe' },
        add,
      });
      expect(turned.status).toBe(200);
    });

    it('чужие и несуществующие долги и операции', async () => {
      const first = await split();
      const second = await split();
      const other = second.debts[0].id;
      const add = (id: string) => ({ add: [{ id, personName: 'Анна', amount: 1 }] });

      const answers: [string, object, number][] = [
        [randomUUID(), {}, 404],
        [first.transaction.id, { update: [{ debtId: other, amount: 1 }] }, 400],
        [first.transaction.id, { remove: [other] }, 400],
        [first.transaction.id, { update: [{ debtId: randomUUID(), amount: 1 }] }, 404],
        [first.transaction.id, { remove: [randomUUID()] }, 200],
        [first.transaction.id, add(other), 409],
      ];
      for (const [id, body, status] of answers) {
        expect((await changeSplit(id, body)).status).toBe(status);
      }
      expect(await debts()).toHaveLength(4);
    });
  });

  describe('правка Долга', () => {
    it('сумма, дата, счёт и направление меняются и у операции, комиссия переезжает следом', async () => {
      const { debt } = await issue({ feeAmount: 15 });

      const res = await editDebt(debt.id, {
        totalAmount: 1200,
        createdAt: NEW_DATE,
        accountId: ctx.secondAccountId,
        debtType: 'taken',
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        totalAmount: 1200,
        remainingAmount: 1200,
        name: 'Долг для Иван',
        createdAt: NEW_DATE,
      });
      const record = await recordOf(debt.transactionId);
      expect(record).toMatchObject({
        type: 'income',
        categoryId: 'debt_taken',
        accountId: ctx.secondAccountId,
      });
      expect(Number(record.amount)).toBe(1200);
      expect(record.date.toISOString()).toBe(NEW_DATE);
      const fee = await recordOf(debt.feeTransactionId);
      expect(fee.accountId).toBe(ctx.secondAccountId);
      expect(fee.date.toISOString()).toBe(NEW_DATE);
      expect(await balance()).toBe(START);
      expect(await balance(ctx.secondAccountId)).toBe(START + 1200 - 15);
    });

    it('комиссия, которую перенесли на другой счёт, за долгом не переезжает', async () => {
      const accounts = ctx.dataSource.getRepository(AccountOrmEntity);
      const third = {
        ...(await accounts.findOneByOrFail({ id: ctx.accountId })),
        id: randomUUID(),
      };
      await accounts.insert(third);
      const { debt } = await issue({ feeAmount: 15 });
      await ctx.patch(`/transactions/${debt.feeTransactionId}`, { accountId: ctx.secondAccountId });

      expect((await editDebt(debt.id, { accountId: third.id })).status).toBe(200);

      expect(await balance()).toBe(START);
      expect(await balance(ctx.secondAccountId)).toBe(START - 15);
      expect(await balance(third.id)).toBe(-1000);
    });

    it('повтор той же правки ничего не сдвигает', async () => {
      const { debt } = await issue({ feeAmount: 15 });
      const body = {
        totalAmount: 1200,
        createdAt: NEW_DATE,
        accountId: ctx.secondAccountId,
        feeAmount: 20,
      };

      const all = [
        ...(await Promise.all([editDebt(debt.id, body), editDebt(debt.id, body)])),
        await editDebt(debt.id, body),
      ];

      expect(all.map((res) => res.status)).toEqual([200, 200, 200]);
      expect(await balance()).toBe(START);
      expect(await balance(ctx.secondAccountId)).toBe(START - 1220);
      expect(await records()).toHaveLength(2);
    });

    it('параллельный платёж не затирается', async () => {
      const { debt } = await issue();

      const [paid, edited] = await Promise.all([
        pay(debt.id, 400),
        editDebt(debt.id, { totalAmount: 1500, description: 'Правка' }),
      ]);

      expect([paid.status, edited.status]).toEqual([201, 200]);
      const after = await debtOf(debt.id);
      expect(Number(after.totalAmount)).toBe(1500);
      expect(Number(after.remainingAmount)).toBe(1100);
      expect(await balance()).toBe(START - 1500 + 400);
    });

    it('обрыв на Долге откатывает и операцию', async () => {
      const { debt } = await issue();
      failDebtSave(1);

      expect((await editDebt(debt.id, { totalAmount: 1200 })).status).toBe(500);

      expect(Number((await recordOf(debt.transactionId)).amount)).toBe(1000);
      expect(await balance()).toBe(START - 1000);
    });

    it('обычное имя пересобирается, своё и присланное остаются', async () => {
      const plain = await issue();
      const receipt = await issue({ name: 'Чек: Korzinka' });

      const renamed = await editDebt(plain.debt.id, { personName: 'Анна' });
      const kept = await editDebt(receipt.debt.id, { personName: 'Анна' });
      const explicit = await editDebt(plain.debt.id, { personName: 'Ольга', name: 'Моё имя' });

      expect(renamed.body).toMatchObject({ name: 'Долг от Анна' });
      expect(kept.body).toMatchObject({ name: 'Чек: Korzinka', personName: 'Анна' });
      expect(explicit.body).toMatchObject({ name: 'Моё имя' });
    });

    it('за операцией должны остаться счёт и сумма, направление при платежах не меняется', async () => {
      const { debt } = await issue();
      expect((await editDebt(debt.id, { accountId: null })).status).toBe(400);
      expect((await editDebt(debt.id, { totalAmount: 0 })).status).toBe(400);

      await pay(debt.id, 100);
      expect((await editDebt(debt.id, { debtType: 'taken' })).status).toBe(409);
      expect((await editDebt(debt.id, { totalAmount: 100 })).status).toBe(409);
      expect((await editDebt(debt.id, { debtType: 'given', description: 'Да' })).status).toBe(200);
      expect(await balance()).toBe(START - 900);
    });

    it('чужой и несуществующий долг', async () => {
      const { debt } = await issue();
      await ctx.dataSource
        .getRepository(DebtOrmEntity)
        .update({ id: debt.id }, { userId: await foreignUser() });

      expect((await editDebt(debt.id, { name: 'Моё' })).status).toBe(403);
      expect((await editDebt(randomUUID(), { name: 'Моё' })).status).toBe(404);
    });

    it('у долга без операции меняется только он сам', async () => {
      const { debt } = await issue({ transactionId: null });

      const res = await editDebt(debt.id, {
        totalAmount: 700,
        createdAt: NEW_DATE,
        accountId: null,
        debtType: 'taken',
      });

      expect(res.body).toMatchObject({ totalAmount: 700, createdAt: NEW_DATE, accountId: null });
      expect(await balance()).toBe(START);
      expect(await records()).toHaveLength(0);
    });

    it('долг участника правится отдельно от расхода', async () => {
      const { transaction, debts: shares } = await split();

      const res = await editDebt(shares[0].id, { totalAmount: 400, createdAt: NEW_DATE });

      expect(res.status).toBe(200);
      const record = await recordOf(transaction.id);
      expect(Number(record.amount)).toBe(1000);
      expect(record.date.toISOString()).toBe(DATE);
      expect(await balance()).toBe(START - 1000);
    });

    it('доля вместе с остальными полями — одним запросом, не больше расхода', async () => {
      const { transaction, debts: shares } = await split();
      const edit = (body: object) => editDebt(shares[0].id, { withinExpense: true, ...body });
      const data = { description: 'за ужин', nextPaymentDate: '2027-01-10', isPrivate: true };

      const over = await edit({ totalAmount: 801, ...data });
      expect(over.status).toBe(400);
      expect(over.body).toMatchObject({ message: 'Доли участников больше суммы расхода' });
      expect((await debtOf(shares[0].id)).description).toBeNull();

      const fits = await edit({ totalAmount: 800, ...data });
      expect(fits.status).toBe(200);
      expect(fits.body).toMatchObject({ totalAmount: 800, description: 'за ужин' });

      // Прежний перебор не мешает, пока не растёт.
      await ctx.dataSource
        .getRepository(TransactionOrmEntity)
        .update({ id: transaction.id }, { amount: 500 });
      expect((await edit({ totalAmount: 801 })).status).toBe(400);
      expect((await edit({ totalAmount: 700 })).status).toBe(200);
    });

    it('предел долей считает обе части оплаты, а без расхода его нет', async () => {
      const second = { accountId: ctx.secondAccountId, amount: 400 };
      const { debts: shares } = await split({ transaction: { amount: 600, secondPart: second } });
      const { debt } = await issue({ transactionId: null });
      const edit = (id: string, totalAmount: number) =>
        editDebt(id, { withinExpense: true, totalAmount });

      expect((await edit(shares[0].id, 800)).status).toBe(200);
      expect((await edit(shares[0].id, 801)).status).toBe(400);
      expect((await edit(debt.id, 5000)).status).toBe(200);
    });

    it('две доли, увеличенные одновременно, расход не превысят', async () => {
      const { debts: shares } = await split();

      const both = await Promise.all(
        shares.map(({ id }) => editDebt(id, { withinExpense: true, totalAmount: 600 })),
      );

      expect(both.map((res) => res.status).sort()).toEqual([200, 400]);
    });

    describe('комиссия', () => {
      const feeOf = async (id: string) => {
        const { feeAmount, feeTransactionId } = await debtOf(id);
        return { amount: Number(feeAmount), recordId: feeTransactionId };
      };

      it('заводится, меняется и убирается вместе со своей записью', async () => {
        const { debt } = await issue();

        await editDebt(debt.id, { feeAmount: 50 });
        const added = await feeOf(debt.id);
        expect(added.amount).toBe(50);
        expect(await balance()).toBe(START - 1050);

        await editDebt(debt.id, { feeAmount: 80 });
        expect(await feeOf(debt.id)).toEqual({ amount: 80, recordId: added.recordId });
        expect(await balance()).toBe(START - 1080);

        await editDebt(debt.id, { feeAmount: 0 });
        expect(await feeOf(debt.id)).toEqual({ amount: 0, recordId: null });
        expect(await records()).toHaveLength(1);
        expect(await balance()).toBe(START - 1000);
      });

      it('запись комиссии удалена раньше — заводится новая, а не 404', async () => {
        const { debt } = await issue({ feeAmount: 15 });
        await ctx.dataSource
          .getRepository(TransactionOrmEntity)
          .delete({ id: debt.feeTransactionId! });

        expect((await editDebt(debt.id, { totalAmount: 1100 })).status).toBe(200);
        expect((await editDebt(debt.id, { feeAmount: 20 })).status).toBe(200);

        const fee = await feeOf(debt.id);
        expect(fee.amount).toBe(20);
        expect(Number((await recordOf(fee.recordId)).amount)).toBe(20);
      });

      it('комиссию без связи с записью и без счёта менять нечем — 400', async () => {
        const old = await issue();
        await ctx.dataSource
          .getRepository(DebtOrmEntity)
          .update({ id: old.debt.id }, { feeAmount: 50 });
        const noAccount = await issue({ transactionId: null, accountId: undefined });

        expect((await editDebt(old.debt.id, { feeAmount: 80 })).status).toBe(400);
        expect((await editDebt(old.debt.id, { feeAmount: 50, name: 'Имя' })).status).toBe(200);
        expect((await editDebt(noAccount.debt.id, { feeAmount: 5 })).status).toBe(400);
        expect(await balance()).toBe(START - 1000);
      });
    });
  });

  describe('прежний POST /debts', () => {
    const body = (over: object) => ({
      name: 'Долг от Иван',
      totalAmount: 300,
      remainingAmount: 300,
      debtType: 'given',
      currency: 'UZS',
      personName: 'Иван',
      accountId: ctx.accountId,
      createdAt: DATE,
      ...over,
    });

    it('сумма, остаток, комиссия и связи — как раньше', async () => {
      const { transaction } = await split({ participants: [] });

      const res = await ctx.post(
        '/debts',
        body({ sourceTransactionId: transaction.id, remainingAmount: 200, feeAmount: 5 }),
      );

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        totalAmount: 300,
        remainingAmount: 200,
        feeAmount: 5,
        sourceTransactionId: transaction.id,
      });
      expect(await balance()).toBe(START - 1005);
    });

    it('чужой счёт долгу не назначить ни при записи, ни при правке', async () => {
      const { accountId } = await createOtherUser(ctx);
      const { debt } = await issue({ transactionId: null });

      expect((await ctx.post('/debts', body({ accountId }))).status).toBe(403);
      expect((await editDebt(debt.id, { accountId })).status).toBe(403);
      expect((await debtOf(debt.id)).accountId).toBe(ctx.accountId);
      expect(await debts()).toHaveLength(1);
    });

    it('счёт удалён: причина по-русски при любой записи и правке', async () => {
      const { debt } = await issue({ transactionId: null });
      const accountId = randomUUID();

      const refused = [
        await ctx.post('/debts/issue', issueBody({ accountId })),
        await ctx.post('/debts/issue', issueBody({ accountId, transactionId: null })),
        await ctx.post('/debts', body({ accountId })),
        await editDebt(debt.id, { accountId }),
      ];

      for (const res of refused) {
        expect(res.status).toBe(404);
        expect((res.body as { message: string }).message).toBe('Счёт не найден');
      }
    });

    it('операции, на которую ссылаются, нет или она чужая — 404 вместо висячего долга', async () => {
      const { transaction } = await split({ participants: [] });
      await ctx.dataSource
        .getRepository(TransactionOrmEntity)
        .update({ id: transaction.id }, { userId: await foreignUser() });

      for (const over of [
        { transactionId: randomUUID() },
        { sourceTransactionId: randomUUID() },
        { sourceTransactionId: transaction.id },
      ]) {
        expect((await ctx.post('/debts', body(over))).status).toBe(404);
      }
      expect(await debts()).toHaveLength(0);
    });
  });
});
