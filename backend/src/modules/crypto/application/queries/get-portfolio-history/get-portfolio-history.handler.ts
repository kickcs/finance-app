import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetPortfolioHistoryQuery } from './get-portfolio-history.query';
import {
  IPortfolioHistoryRepository,
  PORTFOLIO_HISTORY_REPOSITORY,
  PortfolioValuePoint,
} from '../../../domain/repositories/portfolio-history.repository.interface';

@QueryHandler(GetPortfolioHistoryQuery)
export class GetPortfolioHistoryHandler implements IQueryHandler<GetPortfolioHistoryQuery> {
  constructor(
    @Inject(PORTFOLIO_HISTORY_REPOSITORY)
    private readonly history: IPortfolioHistoryRepository,
  ) {}

  async execute({ userId }: GetPortfolioHistoryQuery): Promise<PortfolioValuePoint[]> {
    return this.history.findByUser(userId);
  }
}
