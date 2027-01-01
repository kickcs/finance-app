import type { PeriodUnit } from '../../../domain/repositories/transaction.repository.interface';

export class GetDailyStatsQuery {
  constructor(
    public readonly userId: string,
    public readonly startDate: Date,
    public readonly endDate: Date,
    public readonly timezone: string,
    public readonly accountIds?: string[],
    public readonly groupBy: PeriodUnit = 'day',
  ) {}
}
