import { CommandBus, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException, ForbiddenException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { DeleteTransactionCommand } from './delete-transaction.command';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { LinkedRecordsService } from '../../../../debt/application/linked-records';
import { ReverseSettlementCommand } from '../../../../debt/application/commands/reverse-settlement/reverse-settlement.command';
import { runInTransaction } from '../../../../../shared/infrastructure/run-in-transaction';
import { lockTransactionWithSibling } from '../../helpers/lock-transaction';
import { PostingService } from '../../posting';
import type { Transaction } from '../../../domain/aggregates/transaction';

@CommandHandler(DeleteTransactionCommand)
export class DeleteTransactionHandler implements ICommandHandler<DeleteTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly linkedRecords: LinkedRecordsService,
    private readonly posting: PostingService,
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
    await runInTransaction(this.dataSource, outerManager, (manager) =>
      this.removeLocked(command, found, manager),
    );
  }

  private async removeLocked(
    command: DeleteTransactionCommand,
    found: Transaction,
    manager: EntityManager,
  ): Promise<void> {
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

    const posting = this.posting.open(command.userId, manager);
    posting.remove(transaction);
    if (sibling) posting.remove(sibling);
    await posting.commit();
  }
}
