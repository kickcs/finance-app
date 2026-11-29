import { isFiatCurrencyCode } from '../../../../shared/domain/value-objects';
import type { UsdValuationService } from '../../../crypto/application/services/usd-valuation.service';
import type {
  AnalyticsStats,
  CategoryBreakdown,
  DailyStatsEntry,
  MonthlyStats,
} from '../../domain/repositories/transaction.repository.interface';

/** Итог неполный: часть криптовалюты без снимка и без курса в него не вошла (ADR 0003). */
export interface Completeness {
  isIncomplete: boolean;
}

interface Folded {
  byCurrency: Record<string, number>;
  total: number;
  isIncomplete: boolean;
}

function sum(byCurrency: Record<string, number>): number {
  return Object.values(byCurrency).reduce((total, amount) => total + amount, 0);
}

function hasCrypto(byCurrency: Record<string, number>): boolean {
  return Object.keys(byCurrency).some((currency) => !isFiatCurrencyCode(currency));
}

/** Без криптовалюты суммы и итог не трогаются: фиатный ответ остаётся прежним до бита. */
function fold(
  byCurrency: Record<string, number>,
  total: number,
  valuation: UsdValuationService,
): Folded {
  if (!hasCrypto(byCurrency)) return { byCurrency, total, isIncomplete: false };
  const folded = valuation.foldIntoUsd(byCurrency);
  return { ...folded, total: sum(folded.byCurrency) };
}

/**
 * Крипто-суммы без снимка (запись без курса или до снимков) в USD по текущему курсу; без курса —
 * вон из итога. Суммы со снимком репозиторий уже отдал в USD.
 */
export function valueAnalyticsInUsd(
  stats: AnalyticsStats,
  valuation: UsdValuationService,
): AnalyticsStats & Completeness {
  let isIncomplete = false;
  const categoryBreakdown: CategoryBreakdown[] = [];
  for (const category of stats.categoryBreakdown) {
    const folded = fold(category.amountByCurrency, category.amount, valuation);
    isIncomplete ||= folded.isIncomplete;
    if (folded.total <= 0) continue;
    categoryBreakdown.push({
      ...category,
      amount: folded.total,
      amountByCurrency: folded.byCurrency,
    });
  }

  // Траты выводятся из категорий, как в репозитории: итог совпадает с суммой кольца.
  let expense: Folded = {
    byCurrency: stats.expenseByCurrency,
    total: stats.totalExpense,
    isIncomplete: false,
  };
  if (hasCrypto(stats.expenseByCurrency)) {
    const byCurrency: Record<string, number> = {};
    let total = 0;
    for (const category of categoryBreakdown) {
      if (category.type !== 'expense') continue;
      total += category.amount;
      for (const [currency, amount] of Object.entries(category.amountByCurrency)) {
        byCurrency[currency] = (byCurrency[currency] ?? 0) + amount;
      }
    }
    expense = { byCurrency, total, isIncomplete: false };
  }
  const income = fold(stats.incomeByCurrency, stats.totalIncome, valuation);

  return {
    ...stats,
    totalIncome: income.total,
    totalExpense: expense.total,
    incomeByCurrency: income.byCurrency,
    expenseByCurrency: expense.byCurrency,
    categoryBreakdown,
    isIncomplete: isIncomplete || income.isIncomplete,
  };
}

export function valueMonthlyInUsd(
  stats: MonthlyStats,
  valuation: UsdValuationService,
): MonthlyStats & Completeness {
  const income = fold(stats.incomeByCurrency, stats.totalIncome, valuation);
  const expense = fold(stats.expenseByCurrency, stats.totalExpense, valuation);
  return {
    totalIncome: income.total,
    totalExpense: expense.total,
    incomeByCurrency: income.byCurrency,
    expenseByCurrency: expense.byCurrency,
    isIncomplete: income.isIncomplete || expense.isIncomplete,
  };
}

export function valueDailyInUsd(
  entries: DailyStatsEntry[],
  valuation: UsdValuationService,
): Array<DailyStatsEntry & Completeness> {
  return entries.map((entry) => {
    const income = fold(entry.incomeByCurrency, 0, valuation);
    const expense = fold(entry.expenseByCurrency, 0, valuation);
    return {
      ...entry,
      incomeByCurrency: income.byCurrency,
      expenseByCurrency: expense.byCurrency,
      isIncomplete: income.isIncomplete || expense.isIncomplete,
    };
  });
}
