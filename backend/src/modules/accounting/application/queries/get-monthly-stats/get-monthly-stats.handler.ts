import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GetMonthlyStatsQuery } from './get-monthly-stats.query';
import { PeriodTotals, type MonthTotals } from '../../period-totals';

@QueryHandler(GetMonthlyStatsQuery)
export class GetMonthlyStatsHandler implements IQueryHandler<GetMonthlyStatsQuery> {
  constructor(private readonly periodTotals: PeriodTotals) {}

  execute({ userId, ...month }: GetMonthlyStatsQuery): Promise<MonthTotals> {
    return this.periodTotals.forMonth(userId, month);
  }
}
