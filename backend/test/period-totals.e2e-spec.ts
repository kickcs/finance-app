import { randomUUID } from 'crypto';
import { UNRETURNED_DEBT_CATEGORY_ID } from '../src/modules/accounting/domain/constants/default-categories';
import {
  seedDebt,
  seedDebtReturn,
  seedExpense,
  seedExtraAccount,
} from './helpers/analytics-test-db';
import { setupCryptoTestContext, type CryptoTestContext } from './helpers/crypto-test-db';

type ByCurrency = Record<string, number>;

interface SeriesEntry {
  date: string;
  incomeByCurrency: ByCurrency;
  expenseByCurrency: ByCurrency;
}

interface Categories {
  totalIncome: number;
  totalExpense: number;
  incomeByCurrency: ByCurrency;
  expenseByCurrency: ByCurrency;
  categoryBreakdown: { categoryId: string; type: string; amount: number }[];
}

/** Полдень и ночь 15 апреля по Ташкенту: пояс профиля по умолчанию — Asia/Tashkent. */
const at = (day: string, time = '12:00') => new Date(`2026-${day}T${time}:00+05:00`);

describe('Итоги периода: категории, месяц и ряд по дням на одних данных', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
  }, 30_000);

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const read = async <T>(path: string): Promise<T> => {
    const res = await ctx.get(`/transactions/stats/${path}`);
    expect(res.status).toBe(200);
    return res.body as T;
  };
  const RANGE = 'startDate=2026-04-01&endDate=2026-04-30';
  const categories = (extra = '') => read<Categories>(`analytics?${RANGE}${extra}`);
  const month = () => read<Categories>('monthly?year=2026&month=4');
  const series = (groupBy = 'day', extra = '') =>
    read<SeriesEntry[]>(`daily?${RANGE}&groupBy=${groupBy}${extra}`);
  const on = (entries: SeriesEntry[], date: string) => entries.find((e) => e.date === date);

  const spend = (amount: number, categoryId: string, date: Date, paymentGroupId?: string) =>
    seedExpense({ ctx, amount, categoryId, date, paymentGroupId });
  const earn = (amount: number, date: Date) =>
    seedExpense({ ctx, amount, categoryId: 'salary', date, type: 'income' });

  /** Долг с операцией выдачи (или поверх расхода `sourceId`) и возвратами по нему. */
  const debt = async (
    debtType: 'given' | 'taken',
    amount: number,
    origin: { date: Date } | { sourceId: string },
    returns: [amount: number, date: Date, accountId?: string][] = [],
  ) => {
    const transactionId =
      'date' in origin
        ? await seedExpense({
            ctx,
            amount,
            categoryId: debtType === 'given' ? 'debt_given' : 'debt_taken',
            type: debtType === 'given' ? 'expense' : 'income',
            date: origin.date,
            isDebtRelated: true,
          })
        : null;
    const debtId = await seedDebt({
      ctx,
      debtType,
      totalAmount: amount,
      remainingAmount: 0,
      transactionId,
      sourceTransactionId: 'sourceId' in origin ? origin.sourceId : null,
    });
    for (const [returned, date, accountId] of returns) {
      await seedDebtReturn({ ctx, amount: returned, date, debtId, debtType, accountId });
    }
  };

  it('возврат Долга не уменьшает трату того же дня', async () => {
    await debt('given', 100, { date: at('04-15') }, [[100, at('04-20')]]);
    await spend(50, 'cafe', at('04-15'));

    expect(on(await series(), '2026-04-15')!.expenseByCurrency).toEqual({ UZS: 50 });
    expect((await categories()).totalExpense).toBe(50);
    expect((await month()).totalExpense).toBe(50);
  });

  it('возврат взятого долга не уменьшает доход того же дня', async () => {
    await debt('taken', 100, { date: at('04-15') }, [[100, at('04-20')]]);
    await earn(500, at('04-15'));

    expect(on(await series(), '2026-04-15')!.incomeByCurrency).toEqual({ UZS: 500 });
    expect((await categories()).totalIncome).toBe(500);
  });

  it('взятый долг уходит из дохода того месяца, когда взят, а не когда возвращён', async () => {
    await debt('taken', 300, { date: at('03-10') }, [[300, at('04-05')]]);
    await debt('taken', 100, { date: at('04-15') });
    await debt('taken', 70, { date: at('04-16') }, [[70, at('05-02')]]);

    expect((await categories()).incomeByCurrency).toEqual({ UZS: 100 });
  });

  it('трата в 02:00 попадает в свой местный день', async () => {
    await spend(20, 'taxi', at('04-12', '02:00'));

    const days = await series();
    expect(on(days, '2026-04-12')!.expenseByCurrency).toEqual({ UZS: 20 });
    expect(on(days, '2026-04-11')!.expenseByCurrency).toEqual({});
  });

  it('ряд покрывает период местными днями, неделями с понедельника и месяцами', async () => {
    await spend(7, 'taxi', at('04-06', '00:30'));

    const days = await series();
    expect(days.map((e) => e.date)).toEqual(
      Array.from({ length: 30 }, (_, i) => `2026-04-${String(i + 1).padStart(2, '0')}`),
    );
    const weeks = await series('week');
    expect(weeks.map((e) => e.date)).toEqual([
      '2026-03-30',
      '2026-04-06',
      '2026-04-13',
      '2026-04-20',
      '2026-04-27',
    ]);
    expect(on(weeks, '2026-04-06')!.expenseByCurrency).toEqual({ UZS: 7 });
    expect((await series('month')).map((e) => e.date)).toEqual(['2026-04-01']);
  });

  it('возврат больше расхода не уменьшает соседнюю трату той же категории', async () => {
    const sourceId = await spend(50, 'cafe', at('04-05'));
    await debt('given', 80, { sourceId }, [[80, at('04-06')]]);
    await spend(30, 'cafe', at('04-07'));

    expect((await categories()).totalExpense).toBe(30);
    const days = await series();
    expect(on(days, '2026-04-05')!.expenseByCurrency).toEqual({});
    expect(on(days, '2026-04-07')!.expenseByCurrency).toEqual({ UZS: 30 });
  });

  it('возврат по Оплате с двух счетов переходит на вторую часть', async () => {
    const group = randomUUID();
    const sourceId = await spend(60, 'groceries', at('04-08'), group);
    await spend(40, 'groceries', at('04-08'), group);
    await debt('given', 75, { sourceId }, [[75, at('04-09')]]);

    expect((await categories()).totalExpense).toBe(25);
    expect(on(await series(), '2026-04-08')!.expenseByCurrency).toEqual({ UZS: 25 });
  });

  it.each(['day', 'week', 'month'])(
    'сумма обычных трат и доходов ряда (%s) равна сумме обычных категорий',
    async (groupBy) => {
      const other = await seedExtraAccount({ ctx });
      await debt('given', 100, { date: at('04-15') }, [[60, at('04-20')]]);
      await debt('taken', 200, { date: at('04-15') }, [[200, at('05-03')]]);
      await spend(50, 'cafe', at('04-15'));
      await earn(500, at('04-15', '01:10'));
      const split = await spend(90, 'groceries', at('04-10', '03:00'));
      await debt('given', 35, { sourceId: split }, [
        [20, at('04-28')],
        [15, at('05-10'), other],
      ]);
      const overpaid = await spend(10, 'cafe', at('04-02'));
      await debt('given', 25, { sourceId: overpaid }, [[25, at('04-03')]]);
      await spend(8, 'taxi', at('04-01', '00:30'));
      await spend(9, 'taxi', at('04-30', '23:30'));
      await spend(1000, 'taxi', at('03-31', '23:59'));
      await spend(1000, 'taxi', at('05-01', '00:01'));

      for (const scope of ['', `&accountIds=${ctx.accountId}`]) {
        const stats = await categories(scope);
        const ordinary = (type: string) =>
          stats.categoryBreakdown
            .filter((c) => c.type === type && c.categoryId !== UNRETURNED_DEBT_CATEGORY_ID)
            .reduce((sum, c) => sum + c.amount, 0);
        const entries = await series(groupBy, scope);
        const total = (side: 'incomeByCurrency' | 'expenseByCurrency') =>
          entries.reduce((sum, e) => sum + (e[side].UZS ?? 0), 0);

        expect(total('expenseByCurrency')).toBe(ordinary('expense'));
        expect(total('incomeByCurrency')).toBe(ordinary('income'));
      }
      // 50 + (90 − 35) + 0 + 8 + 9; на экране одного счёта возврат на другой счёт не виден.
      expect((await categories()).totalExpense).toBe(122 + 40);
      expect((await categories(`&accountIds=${ctx.accountId}`)).totalExpense).toBe(137);
    },
  );
});
