import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, BadRequestException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AdjustBalanceCommand } from './adjust-balance.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import { DomainEventPublisher } from '../../../../../shared';
import { currencyDecimals } from '../../../../../shared/domain/value-objects';
import { AccountUnitOfWork } from '../../helpers/account-unit-of-work';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';

@CommandHandler(AdjustBalanceCommand)
export class AdjustBalanceHandler implements ICommandHandler<AdjustBalanceCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly dataSource: DataSource,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(command: AdjustBalanceCommand) {
    const { transaction, account } = await this.dataSource.transaction((manager) =>
      this.adjust(command, manager),
    );

    await this.eventPublisher.publishEvents(account);
    await this.eventPublisher.publishEvents(transaction);

    return toTransactionResponse(transaction);
  }

  private async adjust(command: AdjustBalanceCommand, manager: EntityManager) {
    const { userId, accountId, targetBalance, currency, date, description } = command;

    const accounts = new AccountUnitOfWork(this.accountRepository, manager, userId);
    const account = await accounts.getForChange(accountId);

    const currentBalance = account.getBalance(currency)?.balanceAmount ?? 0;
    const diff = targetBalance - currentBalance;

    // Разница меньше младшего разряда валюты (копейки, сатоши) — корректировать нечего
    if (Math.abs(diff) < 10 ** -currencyDecimals(currency)) {
      throw new BadRequestException('Balance is already correct');
    }

    const transactionId = crypto.randomUUID();
    const isNegative = diff < 0;
    const absoluteAmount = Math.abs(diff);

    const transaction = Transaction.createAdjustment(
      transactionId,
      userId,
      accountId,
      absoluteAmount,
      currency,
      date,
      isNegative,
      description,
    );

    this.usdValuation.stamp(transaction);

    if (isNegative) {
      account.debit(absoluteAmount, currency);
    } else {
      account.credit(absoluteAmount, currency);
    }

    await accounts.saveChanged();
    await this.transactionRepository.save(transaction, manager);
    return { transaction, account };
  }
}
