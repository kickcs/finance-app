import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetBudgetForMonthQuery } from './get-budget-for-month.query';
import { IBudgetRepository, BUDGET_REPOSITORY } from '../../../domain/repositories';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../../accounting/domain/repositories';
import {
  IExchangeRateCache,
  EXCHANGE_RATE_CACHE,
} from '../../../../exchange/application/services/exchange-rate-cache.service';
import { BudgetResponseMapper } from '../../mappers';
import { convertExpensesToCurrency, calcBudgetPercentage } from '../convert-expenses';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';
import { valueMonthlyInUsd } from '../../../../accounting/application/helpers/value-stats-in-usd';
import { roundToCurrency } from '../../../../../shared/domain/value-objects';

@QueryHandler(GetBudgetForMonthQuery)
export class GetBudgetForMonthHandler implements IQueryHandler<GetBudgetForMonthQuery> {
  constructor(
    @Inject(BUDGET_REPOSITORY)
    private readonly budgetRepository: IBudgetRepository,
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(EXCHANGE_RATE_CACHE)
    private readonly exchangeRateCache: IExchangeRateCache,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(query: GetBudgetForMonthQuery) {
    // Fetch override and default in parallel
    const [override, defaultBudget] = await Promise.all([
      this.budgetRepository.findOverride(query.userId, query.year, query.month),
      this.budgetRepository.findDefault(query.userId),
    ]);
    const budget = override ?? defaultBudget;
    if (!budget) {
      return null;
    }

    const stats = valueMonthlyInUsd(
      await this.transactionRepository.getMonthlyStats(
        query.userId,
        query.year,
        query.month,
        query.startDay,
        query.timezone,
      ),
      this.usdValuation,
    );

    const spent = convertExpensesToCurrency(
      stats.expenseByCurrency,
      budget.currency,
      this.exchangeRateCache,
    );

    return {
      budget: BudgetResponseMapper.toResponse(budget),
      spent,
      remaining: roundToCurrency(budget.amount - spent, budget.currency),
      percentage: calcBudgetPercentage(spent, budget.amount),
      isIncomplete: stats.isIncomplete,
    };
  }
}
