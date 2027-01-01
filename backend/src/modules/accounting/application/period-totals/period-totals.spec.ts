import { PeriodTotals } from './period-totals';
import type {
  ITransactionRepository,
  PeriodRow,
  PeriodRowsOptions,
} from '../../domain/repositories/transaction.repository.interface';
import { UsdValuationService } from '../../../crypto/application/services/usd-valuation.service';
import type { IExchangeRateCache } from '../../../exchange/application/services/exchange-rate-cache.service';

const row = (over: Partial<PeriodRow>): PeriodRow => ({
  bucket: null,
  type: 'expense',
  categoryId: 'groceries',
  categoryName: null,
  categoryIcon: null,
  categoryColor: null,
  currency: 'UZS',
  amount: 100,
  ...over,
});

/** SQL-половину держит test/period-totals.e2e-spec.ts; здесь — что итоги делают со строками. */
function setup(rows: PeriodRow[], rates: Record<string, number> = {}) {
  const asked: PeriodRowsOptions[] = [];
  const repository = {
    getPeriodRows: (_userId: string, options: PeriodRowsOptions) => {
      asked.push(options);
      return Promise.resolve(rows);
    },
  } as unknown as ITransactionRepository;
  const cache = {
    resolve: (from: string) => (rates[from] ? { rate: rates[from] } : null),
  } as unknown as IExchangeRateCache;
  return { totals: new PeriodTotals(repository, new UsdValuationService(cache)), asked };
}

const APRIL = {
  startDate: new Date('2026-03-31T19:00:00Z'),
  endDate: new Date('2026-04-30T18:59:59.999Z'),
};

describe('PeriodTotals', () => {
  it('итог трат равен сумме категорий, непогашенные долги — отдельная категория', async () => {
    const { totals } = setup([
      row({ amount: 70 }),
      row({ amount: 5, currency: 'USD' }),
      row({ categoryId: 'debt_given', amount: 30 }),
      row({ type: 'income', categoryId: 'salary', amount: 500 }),
      row({ type: 'income', categoryId: 'debt_taken', amount: 40 }),
    ]);

    const result = await totals.byCategory('u', APRIL);

    expect(result.categoryBreakdown.map((c) => [c.categoryId, c.amount])).toEqual([
      ['groceries', 75],
      ['salary', 500],
      ['__unreturned_debt__', 30],
    ]);
    expect(result).toMatchObject({
      totalExpense: 105,
      expenseByCurrency: { UZS: 100, USD: 5 },
      totalIncome: 540,
      isIncomplete: false,
    });
  });

  it('по части счетов остаток долга не показываем', async () => {
    const { totals } = setup([
      row({}),
      row({ categoryId: 'debt_given' }),
      row({ type: 'income', categoryId: 'debt_taken' }),
    ]);

    const result = await totals.byCategory('u', { ...APRIL, accountIds: ['a'] });

    expect(result).toMatchObject({ totalExpense: 100, totalIncome: 0 });
    expect(result.categoryBreakdown).toHaveLength(1);
  });

  it('имя берётся у категории пользователя, у встроенной — из набора, иначе «Другое»', async () => {
    const { totals } = setup([
      row({
        categoryId: 'x',
        categoryName: 'Рыбалка',
        categoryIcon: 'fish',
        categoryColor: '#111',
      }),
      row({ categoryId: 'salary', type: 'income' }),
      row({ categoryId: 'gone' }),
    ]);

    const { categoryBreakdown } = await totals.byCategory('u', APRIL);

    expect(categoryBreakdown.map((c) => c.categoryName)).toEqual(['Рыбалка', 'Зарплата', 'Другое']);
  });

  it('криптовалюта без курса выпадает из всех срезов и помечает их неполными', async () => {
    const rows = [
      row({ bucket: '2026-04-01', currency: 'CG:PEPE', amount: 9 }),
      row({ bucket: '2026-04-01', currency: 'CG:BTC', amount: 2 }),
    ];
    const { totals } = setup(rows, { 'CG:BTC': 100 });

    const byCategory = await totals.byCategory('u', APRIL);
    const [firstDay, secondDay] = await totals.series('u', APRIL, {
      unit: 'day',
      timezone: 'Asia/Tashkent',
    });

    expect(byCategory).toMatchObject({ expenseByCurrency: { USD: 200 }, isIncomplete: true });
    expect(firstDay).toMatchObject({ expenseByCurrency: { USD: 200 }, isIncomplete: true });
    expect(secondDay).toMatchObject({ expenseByCurrency: {}, isIncomplete: false });
  });

  it('финансовый месяц считается местными сутками от своего первого дня', async () => {
    const { totals, asked } = setup([]);

    await totals.forMonth('u', { year: 2026, month: 12, startDay: 12, timezone: 'Asia/Tashkent' });

    expect(asked).toEqual([
      {
        startDate: new Date('2026-12-11T19:00:00Z'),
        endDate: new Date('2027-01-11T18:59:59.999Z'),
      },
    ]);
  });

  it('долги в ряд не попадают, корзины идут без пропусков через границу года', async () => {
    const { totals } = setup([
      row({ bucket: '2027-01-01', amount: 3 }),
      row({ bucket: '2027-01-01', categoryId: 'debt_given' }),
    ]);

    const entries = await totals.series(
      'u',
      { startDate: new Date('2026-12-30T22:00:00Z'), endDate: new Date('2027-02-01T10:00:00Z') },
      { unit: 'month', timezone: 'Asia/Tashkent' },
    );

    expect(entries.map((e) => [e.date, e.expenseByCurrency])).toEqual([
      ['2026-12-01', {}],
      ['2027-01-01', { UZS: 3 }],
      ['2027-02-01', {}],
    ]);
  });
});
