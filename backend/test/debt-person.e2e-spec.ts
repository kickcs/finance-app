import { randomUUID } from 'crypto';
import { setupHistoryTestContext, type HistoryTestContext } from './helpers/history-test-db';
import { TransactionOrmEntity } from '../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import { DebtOrmEntity } from '../src/modules/debt/infrastructure/persistence/typeorm/debt.orm-entity';

interface Page {
  groups: { personName: string; debtType: string; debts: { name: string }[] }[];
  totalSummary: { totalGiven: Record<string, number>; totalTaken: Record<string, number> };
  nextCursor: { personName: string; debtType: string; createdAt: string } | null;
  hasMore: boolean;
  totalDebtsCount: number;
}

/** «Иван» и «иван » — один человек и для Зачёта, и для списка, и для фильтра. */
describe('Долги одного человека', () => {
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
  });

  const seed = async (over: Partial<DebtOrmEntity> & { name: string }): Promise<string> => {
    const id = randomUUID();
    await ctx.dataSource.getRepository(DebtOrmEntity).insert({
      id,
      userId: ctx.userId,
      totalAmount: 100,
      remainingAmount: 100,
      debtType: 'given',
      currency: 'UZS',
      accountId: ctx.accountId,
      ...over,
    });
    return id;
  };

  const page = async (query = ''): Promise<Page> => {
    const res = await ctx.get(`/debts/paginated?status=active${query}`);
    expect(res.status).toBe(200);
    return res.body as Page;
  };
  const namesOf = ({ groups }: Page) =>
    groups.map(
      (group) =>
        `${group.personName}/${group.debtType}: ${group.debts.map((debt) => debt.name).join(',')}`,
    );

  const day = (n: number) => new Date(Date.UTC(2026, 11, n, 12));

  it('зачёт находит встречные долги независимо от регистра и пробелов', async () => {
    const given = await seed({
      name: 'given',
      personName: 'Иван',
      totalAmount: 300,
      remainingAmount: 300,
    });
    const taken = await seed({ name: 'taken', personName: 'иван ', debtType: 'taken' });
    const other = await seed({ name: 'other', personName: 'Иванна', debtType: 'taken' });

    const res = await ctx.post('/debts/offset', { personName: ' ИВАН', currency: 'UZS' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ offsetAmount: 100 });
    const left = async (id: string) =>
      Number(
        (await ctx.dataSource.getRepository(DebtOrmEntity).findOneByOrFail({ id })).remainingAmount,
      );
    expect(await Promise.all([given, taken, other].map(left))).toEqual([200, 0, 100]);
  });

  it('список собирает человека в одну группу под самым новым написанием', async () => {
    await seed({ name: 'a', personName: 'Иван', createdAt: day(1) });
    await seed({ name: 'b', personName: 'иван ', createdAt: day(3) });
    await seed({ name: 'c', personName: 'Анна', createdAt: day(2) });
    await seed({ name: 'd', personName: 'ИВАН', createdAt: day(1), debtType: 'taken' });
    await seed({ name: 'e', personName: null, createdAt: day(1) });

    const all = await page();

    expect(namesOf(all)).toEqual([
      'иван /given: b,a',
      'Анна/given: c',
      '/given: e',
      'ИВАН/taken: d',
    ]);
    expect(all).toMatchObject({ hasMore: false, nextCursor: null, totalDebtsCount: 5 });
  });

  it('фильтр по человеку, валюте и состоянию; итог не считает скрытые долги', async () => {
    await seed({ name: 'a', personName: 'Иван', remainingAmount: 0.1 });
    await seed({ name: 'b', personName: 'иван ', remainingAmount: 0.2 });
    await seed({ name: 'hidden', personName: 'Иван', isPrivate: true });
    await seed({ name: 'usd', personName: 'Иван', currency: 'USD', debtType: 'taken' });
    await seed({ name: 'closed', personName: 'Иван', isClosed: true, remainingAmount: 0 });
    await seed({ name: 'other', personName: 'Анна' });

    const ivan = await page(`&personName=${encodeURIComponent(' ИВАН')}`);
    const ivanSums = await page(`&personName=${encodeURIComponent('иван')}&currency=UZS`);

    expect(ivan.totalDebtsCount).toBe(4);
    expect(ivan.totalSummary).toEqual({ totalGiven: { UZS: 0.3 }, totalTaken: { USD: 100 } });
    expect(ivanSums.totalDebtsCount).toBe(3);
    expect(ivanSums.totalSummary).toEqual({ totalGiven: { UZS: 0.3 }, totalTaken: {} });
    const closed = await ctx.get('/debts/paginated?status=closed');
    expect(namesOf(closed.body as Page)).toEqual(['Иван/given: closed']);
  });

  it('страницы не теряют и не повторяют группы, в том числе с одинаковой датой', async () => {
    for (const person of ['Иван', 'анна', 'Борис', 'Вера']) {
      await seed({ name: person, personName: person, createdAt: day(2) });
      await seed({ name: `${person} 2`, personName: `${person} `, createdAt: day(1) });
      await seed({ name: `${person} 3`, personName: person, createdAt: day(2), debtType: 'taken' });
    }

    const seen: string[] = [];
    let cursor = '';
    for (let i = 0; i < 10; i++) {
      const { groups, nextCursor, hasMore } = await page(`&pageSize=3${cursor}`);
      seen.push(...groups.map((group) => `${group.personName}/${group.debtType}`));
      expect(hasMore).toBe(nextCursor !== null);
      if (!nextCursor) break;
      const { personName, debtType, createdAt } = nextCursor;
      cursor =
        `&cursorPersonName=${encodeURIComponent(personName)}` +
        `&cursorDebtType=${debtType}&cursorCreatedAt=${createdAt}`;
    }

    expect(seen).toEqual(
      ['анна', 'Борис', 'Вера', 'Иван'].flatMap((name) => [`${name}/given`, `${name}/taken`]),
    );
  });
});
