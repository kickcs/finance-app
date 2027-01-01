import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GetAnalyticsStatsQuery } from './get-analytics-stats.query';
import { PeriodTotals, type CategoryTotals } from '../../period-totals';

@QueryHandler(GetAnalyticsStatsQuery)
export class GetAnalyticsStatsHandler implements IQueryHandler<GetAnalyticsStatsQuery> {
  constructor(private readonly periodTotals: PeriodTotals) {}

  execute({ userId, ...period }: GetAnalyticsStatsQuery): Promise<CategoryTotals> {
    return this.periodTotals.byCategory(userId, period);
  }
}
