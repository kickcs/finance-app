import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateAccountCommand } from './create-account.command';
import { Account } from '../../../domain/aggregates/account';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { DomainEventPublisher } from '../../../../../shared';
import { isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';
import { toAccountResponse } from '../../shared/account-response.helper';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';

@CommandHandler(CreateAccountCommand)
export class CreateAccountHandler implements ICommandHandler<CreateAccountCommand> {
  constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly dataSource: DataSource,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(command: CreateAccountCommand) {
    const account = Account.create(
      crypto.randomUUID(),
      command.userId,
      command.name,
      command.icon,
      command.color,
      command.type,
      command.order,
      command.balances,
      command.typeFields,
    );

    const openings = this.openingPositionsOf(account);
    let savedAccount: Account;
    if (openings.length === 0) {
      savedAccount = await this.accountRepository.save(account);
    } else {
      savedAccount = await this.dataSource.transaction(async (manager) => {
        const saved = await this.accountRepository.save(account, manager);
        await this.transactionRepository.saveMany(openings, manager);
        return saved;
      });
    }

    await this.eventPublisher.publishEvents(account);
    for (const opening of openings) await this.eventPublisher.publishEvents(opening);

    return toAccountResponse(savedAccount);
  }

  /**
   * Криптовалюта в форме счёта — начальная позиция без суммы: снимок фиксирует курс на день
   * ввода, иначе средняя цена плыла бы за курсом. Баланс уже задан, повторно не зачисляется.
   */
  private openingPositionsOf(account: Account): Transaction[] {
    return account.balances
      .filter((b) => !isFiatCurrencyCode(b.currencyCode) && b.balanceAmount > 0)
      .map((b) => {
        const opening = Transaction.createOpeningPosition(
          crypto.randomUUID(),
          account.userId,
          account.id,
          b.balanceAmount,
          b.currencyCode,
          account.createdAt,
          null,
        );
        this.usdValuation.stamp(opening);
        return opening;
      });
  }
}
