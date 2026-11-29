import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetDailyStatsQuery } from './get-daily-stats.query';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';
import { valueDailyInUsd } from '../../helpers/value-stats-in-usd';

@QueryHandler(GetDailyStatsQuery)
export class GetDailyStatsHandler implements IQueryHandler<GetDailyStatsQuery> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(query: GetDailyStatsQuery) {
    const entries = await this.transactionRepository.getDailyStats(query.userId, {
      startDate: query.startDate,
      endDate: query.endDate,
      accountIds: query.accountIds,
      groupBy: query.groupBy,
    });
    return valueDailyInUsd(entries, this.usdValuation);
  }
}
