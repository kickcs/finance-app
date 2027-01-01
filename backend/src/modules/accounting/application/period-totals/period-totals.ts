import { Inject, Injectable } from '@nestjs/common';
import {
  ITransactionRepository,
  PeriodRow,
  PeriodUnit,
  TRANSACTION_REPOSITORY,
} from '../../domain/repositories/transaction.repository.interface';
import {
  DEBT_CATEGORY_IDS,
  getDefaultCategoryById,
  UNRETURNED_DEBT_CATEGORY_ID,
} from '../../domain/constants/default-categories';
import { UsdValuationService } from '../../../crypto/application/services/usd-valuation.service';
import { formatDateInTz, formatDateUTC, startOfDayInTz } from '../../../../shared/utils/date';
import { getFinancialMonthBounds } from '../../../../shared/utils/financial-period';

export type ByCurrency = Record<string, number>;

/** Границы — моменты, обе включаются. */
export interface Period {
  startDate: Date;
  endDate: Date;
  accountIds?: string[];
}

export interface FinancialMonth {
  year: number;
  month: number;
  startDay: number;
  timezone: string;
}

interface Totals {
  totalIncome: number;
  totalExpense: number;
  incomeByCurrency: ByCurrency;
  expenseByCurrency: ByCurrency;
  /** Часть криптовалюты без снимка и без курса в итог не вошла (ADR 0003). */
  isIncomplete: boolean;
}

export interface CategoryBreakdown {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  type: 'income' | 'expense';
  amount: number;
  amountByCurrency: ByCurrency;
}

export interface CategoryTotals extends Totals {
  categoryBreakdown: CategoryBreakdown[];
}

export type MonthTotals = Totals;

export interface SeriesEntry {
  /** Первый день корзины в поясе пользователя. */
  date: string;
  incomeByCurrency: ByCurrency;
  expenseByCurrency: ByCurrency;
  isIncomplete: boolean;
}

const LOAN_CATEGORY_IDS: readonly string[] = [DEBT_CATEGORY_IDS.GIVEN, DEBT_CATEGORY_IDS.TAKEN];

function isLoan(row: PeriodRow): boolean {
  return LOAN_CATEGORY_IDS.includes(row.categoryId);
}

function add(into: ByCurrency, from: ByCurrency): void {
  for (const [currency, amount] of Object.entries(from)) {
    into[currency] = (into[currency] ?? 0) + amount;
  }
}

function sum(byCurrency: ByCurrency): number {
  return Object.values(byCurrency).reduce((total, amount) => total + amount, 0);
}

function sumRows(rows: PeriodRow[]): ByCurrency {
  const byCurrency: ByCurrency = {};
  for (const row of rows) add(byCurrency, { [row.currency]: row.amount });
  return byCurrency;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

/** Первые дни всех корзин, которые задевает период; неделя начинается с понедельника. */
function bucketDates(period: Period, unit: PeriodUnit, timezone: string): string[] {
  const last = formatDateInTz(period.endDate, timezone);
  // Календарь считается в UTC только как арифметика дат: пояс уже учтён в строке.
  const day = new Date(`${formatDateInTz(period.startDate, timezone)}T00:00:00Z`);
  if (unit === 'week') day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  if (unit === 'month') day.setUTCDate(1);

  const dates: string[] = [];
  for (let date = formatDateUTC(day); date <= last; date = formatDateUTC(day)) {
    dates.push(date);
    if (unit === 'month') day.setUTCMonth(day.getUTCMonth() + 1);
    else day.setUTCDate(day.getUTCDate() + (unit === 'week' ? 7 : 1));
  }
  return dates;
}

/**
 * Итоги периода: категории, месяц и ряд — срезы одних и тех же строк. Возврат уменьшает операцию,
 * с которой начался Долг, в её день и не больше её суммы. Поэтому сумма обычных трат ряда равна
 * сумме обычных категорий.
 */
@Injectable()
export class PeriodTotals {
  constructor(
    @Inject(TRANSACTION_REPOSITORY) private readonly transactions: ITransactionRepository,
    private readonly valuation: UsdValuationService,
  ) {}

  /**
   * Категории и итог, который с ними сходится. Непогашенные выданные Долги — отдельная категория
   * «Невозвращённые долги», непогашенные взятые — часть дохода.
   */
  async byCategory(userId: string, period: Period): Promise<CategoryTotals> {
    const rows = await this.transactions.getPeriodRows(userId, period);
    // Долг и его возврат часто лежат на разных счетах: по части счетов остаток долга не посчитать.
    const loans = period.accountIds?.length ? [] : rows.filter(isLoan);
    const ordinary = rows.filter((row) => !isLoan(row));

    const categories: CategoryBreakdown[] = [];
    const expenseByCurrency: ByCurrency = {};
    let isIncomplete = false;

    const addCategory = (
      group: PeriodRow[],
      details: Omit<CategoryBreakdown, 'type' | 'amount' | 'amountByCurrency'>,
    ) => {
      const folded = this.valuation.foldIntoUsd(sumRows(group));
      isIncomplete ||= folded.isIncomplete;
      const amount = sum(folded.byCurrency);
      if (amount <= 0) return;
      const { type } = group[0];
      categories.push({ ...details, type, amount, amountByCurrency: folded.byCurrency });
      if (type === 'expense') add(expenseByCurrency, folded.byCurrency);
    };

    for (const group of groupBy(ordinary, (row) => `${row.type}:${row.categoryId}`).values()) {
      const [row] = group;
      const preset = getDefaultCategoryById(row.categoryId);
      addCategory(group, {
        categoryId: row.categoryId,
        categoryName: row.categoryName ?? preset?.name ?? 'Другое',
        categoryIcon: row.categoryIcon ?? preset?.icon ?? 'more_horiz',
        categoryColor: row.categoryColor ?? preset?.color ?? '#6B7280',
      });
    }
    const given = loans.filter((row) => row.categoryId === DEBT_CATEGORY_IDS.GIVEN);
    if (given.length > 0) {
      addCategory(given, {
        categoryId: UNRETURNED_DEBT_CATEGORY_ID,
        categoryName: 'Невозвращённые долги',
        categoryIcon: 'handshake',
        categoryColor: '#9CA3AF',
      });
    }

    const taken = loans.filter((row) => row.categoryId === DEBT_CATEGORY_IDS.TAKEN);
    const income = this.valuation.foldIntoUsd(
      sumRows([...ordinary.filter((row) => row.type === 'income'), ...taken]),
    );

    return {
      totalIncome: sum(income.byCurrency),
      totalExpense: categories.reduce((t, c) => (c.type === 'expense' ? t + c.amount : t), 0),
      incomeByCurrency: income.byCurrency,
      expenseByCurrency,
      categoryBreakdown: categories,
      isIncomplete: isIncomplete || income.isIncomplete,
    };
  }

  /** Финансовый месяц: те же числа, что у аналитики за эти дни. */
  async forMonth(userId: string, month: FinancialMonth): Promise<MonthTotals> {
    const { start, end } = getFinancialMonthBounds(month.year, month.month, month.startDay);
    const localMidnight = (date: Date) => startOfDayInTz(formatDateLocal(date), month.timezone);
    const { categoryBreakdown: _, ...totals } = await this.byCategory(userId, {
      startDate: localMidnight(start),
      endDate: new Date(localMidnight(end).getTime() - 1),
    });
    return totals;
  }

  /** Обычные траты и доходы по корзинам, без пропусков: пустая корзина — пустые суммы. */
  async series(
    userId: string,
    period: Period,
    { unit, timezone }: { unit: PeriodUnit; timezone: string },
  ): Promise<SeriesEntry[]> {
    const rows = await this.transactions.getPeriodRows(userId, {
      ...period,
      bucket: { unit, timezone },
    });
    const byDate = groupBy(
      rows.filter((row) => !isLoan(row)),
      (row) => row.bucket!,
    );
    return bucketDates(period, unit, timezone).map((date) => {
      const bucket = byDate.get(date) ?? [];
      const income = this.valuation.foldIntoUsd(sumRows(bucket.filter((r) => r.type === 'income')));
      const expense = this.valuation.foldIntoUsd(
        sumRows(bucket.filter((r) => r.type === 'expense')),
      );
      return {
        date,
        incomeByCurrency: income.byCurrency,
        expenseByCurrency: expense.byCurrency,
        isIncomplete: income.isIncomplete || expense.isIncomplete,
      };
    });
  }
}

/** `getFinancialMonthBounds` отдаёт календарный день в местных полях Date. */
function formatDateLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
