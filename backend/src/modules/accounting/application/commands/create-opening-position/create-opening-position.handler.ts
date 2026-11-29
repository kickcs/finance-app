import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { BadRequestException, ForbiddenException, Inject, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateOpeningPositionCommand } from './create-opening-position.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import {
  ACCOUNT_REPOSITORY,
  IAccountRepository,
} from '../../../domain/repositories/account.repository.interface';
import { DomainEventPublisher } from '../../../../../shared';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import {
  UsdValuationService,
  roundSnapshot,
} from '../../../../crypto/application/services/usd-valuation.service';
import { catalogIdFromCryptoKey } from '../../../../crypto/domain/crypto-key';

@CommandHandler(CreateOpeningPositionCommand)
export class CreateOpeningPositionHandler implements ICommandHandler<CreateOpeningPositionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly dataSource: DataSource,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(command: CreateOpeningPositionCommand) {
    const { userId, accountId, amount, date, description } = command;
    const currency = command.currency.trim().toUpperCase();
    if (catalogIdFromCryptoKey(currency) === null) {
      throw new BadRequestException('Начальная позиция бывает только в криптовалюте');
    }

    const account = await this.accountRepository.findByIdWithBalances(accountId);
    if (!account) throw new NotFoundException('Account not found');
    if (account.userId !== userId) {
      throw new ForbiddenException('Account does not belong to user');
    }

    const usdValue = command.usdValue === null ? null : roundSnapshot(command.usdValue);
    const transaction = Transaction.createOpeningPosition(
      crypto.randomUUID(),
      userId,
      accountId,
      amount,
      currency,
      date,
      usdValue,
      description,
    );
    this.usdValuation.stamp(transaction);
    // Валюты на счёте может ещё не быть: так крипту и добавляют в существующий счёт.
    account.credit(amount, currency);

    await this.dataSource.transaction(async (manager) => {
      await this.accountRepository.save(account, manager);
      await this.transactionRepository.save(transaction, manager);
    });

    await this.eventPublisher.publishEvents(account);
    await this.eventPublisher.publishEvents(transaction);

    return toTransactionResponse(transaction);
  }
}
