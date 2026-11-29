import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetCurrenciesInUseQuery } from './get-currencies-in-use.query';
import {
  IAccountBalanceRepository,
  ACCOUNT_BALANCE_REPOSITORY,
} from '../../../domain/repositories/account-balance.repository.interface';

@QueryHandler(GetCurrenciesInUseQuery)
export class GetCurrenciesInUseHandler implements IQueryHandler<GetCurrenciesInUseQuery> {
  constructor(
    @Inject(ACCOUNT_BALANCE_REPOSITORY)
    private readonly accountBalanceRepository: IAccountBalanceRepository,
  ) {}

  async execute(): Promise<string[]> {
    return this.accountBalanceRepository.findCurrenciesInUse();
  }
}
