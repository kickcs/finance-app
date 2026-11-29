import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { CryptoLedgerEntry, GetCryptoLedgerQuery } from './get-crypto-ledger.query';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';

@QueryHandler(GetCryptoLedgerQuery)
export class GetCryptoLedgerHandler implements IQueryHandler<GetCryptoLedgerQuery> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
  ) {}

  async execute({ userId }: GetCryptoLedgerQuery): Promise<CryptoLedgerEntry[]> {
    const transactions = await this.transactionRepository.findWithCryptoSide(userId);
    return transactions.map((t) => ({
      id: t.id,
      type: t.typeValue,
      categoryId: t.categoryId,
      accountId: t.accountId,
      toAccountId: t.toAccountId,
      amount: t.amountValue,
      currency: t.currency,
      toAmount: t.toAmountValue,
      toCurrency: t.toCurrency,
      isInformational: t.isInformational,
      isDebtRelated: t.isDebtRelated,
      usdValue: t.usdValue,
      date: t.date,
    }));
  }
}
