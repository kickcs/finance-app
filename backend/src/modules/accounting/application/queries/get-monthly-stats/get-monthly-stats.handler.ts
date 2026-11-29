import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetMonthlyStatsQuery } from './get-monthly-stats.query';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';
import { valueMonthlyInUsd } from '../../helpers/value-stats-in-usd';

@QueryHandler(GetMonthlyStatsQuery)
export class GetMonthlyStatsHandler implements IQueryHandler<GetMonthlyStatsQuery> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(query: GetMonthlyStatsQuery) {
    const stats = await this.transactionRepository.getMonthlyStats(
      query.userId,
      query.year,
      query.month,
      query.startDay,
      query.timezone,
    );
    return valueMonthlyInUsd(stats, this.usdValuation);
  }
}
