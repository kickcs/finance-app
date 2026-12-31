import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { BadRequestException, Inject } from '@nestjs/common';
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
import { AccountUnitOfWork } from '../../helpers/account-unit-of-work';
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

    const account = await this.dataSource.transaction(async (manager) => {
      const accounts = new AccountUnitOfWork(this.accountRepository, manager, userId);
      const target = await accounts.getForChange(accountId);
      // Валюты на счёте может ещё не быть: так крипту и добавляют в существующий счёт.
      target.credit(amount, currency);
      await accounts.saveChanged();
      await this.transactionRepository.save(transaction, manager);
      return target;
    });

    await this.eventPublisher.publishEvents(account);
    await this.eventPublisher.publishEvents(transaction);

    return toTransactionResponse(transaction);
  }
}
