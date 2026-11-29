import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetCryptoHoldersQuery } from './get-crypto-holders.query';
import {
  ACCOUNT_BALANCE_REPOSITORY,
  IAccountBalanceRepository,
} from '../../../domain/repositories/account-balance.repository.interface';

@QueryHandler(GetCryptoHoldersQuery)
export class GetCryptoHoldersHandler implements IQueryHandler<GetCryptoHoldersQuery> {
  constructor(
    @Inject(ACCOUNT_BALANCE_REPOSITORY)
    private readonly accountBalanceRepository: IAccountBalanceRepository,
  ) {}

  async execute(): Promise<string[]> {
    return this.accountBalanceRepository.findUserIdsWithCrypto();
  }
}
