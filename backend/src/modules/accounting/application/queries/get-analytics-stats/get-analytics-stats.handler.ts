import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetAnalyticsStatsQuery } from './get-analytics-stats.query';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';
import { valueAnalyticsInUsd } from '../../helpers/value-stats-in-usd';

@QueryHandler(GetAnalyticsStatsQuery)
export class GetAnalyticsStatsHandler implements IQueryHandler<GetAnalyticsStatsQuery> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(query: GetAnalyticsStatsQuery) {
    const stats = await this.transactionRepository.getAnalyticsStats(query.userId, {
      startDate: query.startDate,
      endDate: query.endDate,
      accountIds: query.accountIds,
    });
    return valueAnalyticsInUsd(stats, this.usdValuation);
  }
}
