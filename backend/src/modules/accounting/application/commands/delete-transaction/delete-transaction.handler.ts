import { CommandBus, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException, ForbiddenException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { DeleteTransactionCommand } from './delete-transaction.command';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import { LinkedRecordsService } from '../../../../debt/application/linked-records';
import { ReverseSettlementCommand } from '../../../../debt/application/commands/reverse-settlement/reverse-settlement.command';
import { DomainEventPublisher } from '../../../../../shared';
import type { AggregateRoot } from '../../../../../shared/domain/base';
import { runInTransaction } from '../../../../../shared/infrastructure/run-in-transaction';
import { lockTransactionWithSibling } from '../../helpers/lock-transaction';
import { BalanceCalculationService, TransferDomainService } from '../../../domain/services';
import type { Transaction } from '../../../domain/aggregates/transaction';

@CommandHandler(DeleteTransactionCommand)
export class DeleteTransactionHandler implements ICommandHandler<DeleteTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    private readonly linkedRecords: LinkedRecordsService,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly commandBus: CommandBus,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: DeleteTransactionCommand): Promise<void> {
    // Внешний менеджер: все чтения идут через него, иначе вторая запись того же
    // счёта перечитает баланс мимо открытой транзакции и затрёт первую.
    const outerManager = command.manager;
    const found = await this.transactionRepository.findById(command.id, outerManager);

    if (!found) {
      throw new NotFoundException('Transaction not found');
    }

    if (found.userId !== command.userId) {
      throw new ForbiddenException('Transaction does not belong to user');
    }

    // С `skipDebtCheck` команда приходит от самой отмены расчёта или удаления долга:
    // записи снимаются по одной, а остатки долгов правит вызывающий.
    if (!command.skipDebtCheck) {
      // Запись расчёта не живёт отдельно: уходит расчёт целиком, с проверкой порядка и остатков.
      const settlementId = this.linkedRecords.settlementToReverse(found);
      if (settlementId) {
        await this.commandBus.execute(
          new ReverseSettlementCommand(settlementId, command.userId, outerManager),
        );
        return;
      }
    }

    // Откат балансов и удаление — одной транзакцией БД: внешней, если передана, иначе своей.
    const changed = await runInTransaction(this.dataSource, outerManager, (manager) =>
      this.removeLocked(command, found, manager),
    );

    // События уходят после записи; во внешней транзакции коммит ещё за вызывающим.
    for (const aggregate of changed) {
      await this.eventPublisher.publishEvents(aggregate);
    }
  }

  private async removeLocked(
    command: DeleteTransactionCommand,
    found: Transaction,
    manager: EntityManager,
  ): Promise<AggregateRoot[]> {
    // Долги запираются раньше операции, как во всех операциях с Долгом.
    const debts = command.skipDebtCheck
      ? null
      : await this.linkedRecords.lock(found, command.userId, manager);
    // Вторая часть оплаты с двух счетов удаляется вместе со строкой: операция одна.
    const { transaction, sibling } = await lockTransactionWithSibling(
      this.transactionRepository,
      found,
      manager,
    );

    await debts?.remove();

    // Informational transactions never modified the account balance, so we skip
    // the reversal step entirely. Loading the account is also unnecessary.
    const movesMoney = !transaction.isInformational;
    await this.accountRepository.lockForUpdate(
      [
        movesMoney ? transaction.accountId : null,
        movesMoney ? transaction.toAccountId : null,
        sibling?.accountId,
      ].filter((id): id is string => !!id),
      manager,
    );
    const account = movesMoney
      ? await this.accountRepository.findByIdForUpdate(transaction.accountId, manager)
      : null;
    // Части оплаты всегда на разных счетах, поэтому отдельная загрузка безопасна.
    const siblingAccount = sibling
      ? await this.accountRepository.findByIdForUpdate(sibling.accountId, manager)
      : null;

    // Mark transaction as deleted (raises event)
    transaction.markDeleted();
    sibling?.markDeleted();

    if (account) {
      if (transaction.type.isTransfer() && transaction.toAccountId) {
        // Intra-account conversion: both sides must share one aggregate
        // instance, otherwise the second save overwrites the first.
        const toAccount =
          transaction.toAccountId === transaction.accountId
            ? account
            : await this.accountRepository.findByIdForUpdate(transaction.toAccountId, manager);
        if (!toAccount) {
          throw new NotFoundException(
            'Destination account not found, cannot safely delete transfer',
          );
        }
        TransferDomainService.reverseTransfer(
          account,
          toAccount,
          transaction.amountValue,
          transaction.currency,
          transaction.toAmountValue!,
          transaction.toCurrency!,
        );
        if (toAccount !== account) {
          await this.accountRepository.save(toAccount, manager);
        }
      } else {
        BalanceCalculationService.reverseTransaction(account, transaction);
      }
      await this.accountRepository.save(account, manager);
    }

    if (sibling && siblingAccount) {
      BalanceCalculationService.reverseTransaction(siblingAccount, sibling);
      await this.accountRepository.save(siblingAccount, manager);
    }

    await this.transactionRepository.delete(command.id, manager);
    if (sibling) {
      await this.transactionRepository.delete(sibling.id, manager);
    }

    return [account, siblingAccount, transaction, sibling].filter(
      (aggregate) => aggregate !== null,
    );
  }
}
