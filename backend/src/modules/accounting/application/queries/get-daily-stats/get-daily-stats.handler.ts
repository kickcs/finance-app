import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GetDailyStatsQuery } from './get-daily-stats.query';
import { PeriodTotals, type SeriesEntry } from '../../period-totals';

@QueryHandler(GetDailyStatsQuery)
export class GetDailyStatsHandler implements IQueryHandler<GetDailyStatsQuery> {
  constructor(private readonly periodTotals: PeriodTotals) {}

  execute({ userId, timezone, groupBy, ...period }: GetDailyStatsQuery): Promise<SeriesEntry[]> {
    return this.periodTotals.series(userId, period, { unit: groupBy, timezone });
  }
}
