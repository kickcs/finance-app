import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { UpdateTransactionCommand } from './update-transaction.command';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { IDebtRepository, DEBT_REPOSITORY } from '../../../../debt/domain/repositories';
import { LinkedRecordsService } from '../../../../debt/application/linked-records';
import { runInTransaction } from '../../../../../shared/infrastructure/run-in-transaction';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import { lockTransactionWithSibling } from '../../helpers/lock-transaction';
import { PostingService } from '../../posting';
import { Transaction } from '../../../domain/aggregates/transaction';
import { isServiceCategoryId } from '../../../domain/constants/default-categories';

type Changes = UpdateTransactionCommand['data'];

@CommandHandler(UpdateTransactionCommand)
export class UpdateTransactionHandler implements ICommandHandler<UpdateTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(DEBT_REPOSITORY)
    private readonly debtRepository: IDebtRepository,
    private readonly linkedRecords: LinkedRecordsService,
    private readonly posting: PostingService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: UpdateTransactionCommand) {
    const found = await this.transactionRepository.findById(command.id, command.manager);

    if (!found) {
      throw new NotFoundException('Transaction not found');
    }

    if (found.userId !== command.userId) {
      throw new ForbiddenException('Transaction does not belong to user');
    }

    const { transaction, paymentSibling } = await runInTransaction(
      this.dataSource,
      command.manager,
      (manager) => this.updateLocked(command, found, manager),
    );
    return toTransactionResponse(transaction, paymentSibling);
  }

  private async updateLocked(
    { userId, data, skipDebtCheck }: UpdateTransactionCommand,
    found: Transaction,
    manager: EntityManager,
  ): Promise<{ transaction: Transaction; paymentSibling: Transaction | null }> {
    // Долги запираются раньше операции, как во всех операциях с Долгом.
    const debts = skipDebtCheck ? null : await this.linkedRecords.lock(found, userId, manager);
    const { transaction, sibling } = await lockTransactionWithSibling(
      this.transactionRepository,
      found,
      manager,
    );

    await debts?.edit(transaction, sibling, data);

    if (convertsTransferWithoutRegularCategory(transaction, data)) {
      throw new BadRequestException('Выберите категорию операции');
    }

    const { secondPart, ...fields } = data;
    const date = data.date ? new Date(data.date) : undefined;
    // Вторая часть оплаты есть после правки: её задали или не тронули существующую.
    const keepsSecondPart = secondPart !== null && (secondPart !== undefined || sibling !== null);
    if (keepsSecondPart) assertCanHaveSecondPart(transaction, sibling, data);

    const posting = this.posting.open(userId, manager);
    const keepsLostDestination = lacksDestination(transaction) && !data.toAccountId;
    posting.edit(transaction, () => {
      // Пару убирают, либо она уже пропала вместе со своим счётом.
      if (!keepsSecondPart) transaction.leavePaymentGroup();
      transaction.update({ ...fields, date });
    });
    // Перевод, у которого удалили счёт зачисления, правится и так; потерять получателя правкой нельзя.
    if (!keepsLostDestination && lacksDestination(transaction)) {
      throw new BadRequestException('toAccountId and toAmount are required for transfers');
    }

    let paymentSibling: Transaction | null = null;
    if (keepsSecondPart && sibling) {
      posting.edit(sibling, () => {
        sibling.update({
          accountId: secondPart?.accountId,
          amount: secondPart?.amount,
          currency: data.currency,
          type: data.type,
          categoryId: data.categoryId,
          description: data.description,
          date,
        });
      });
      paymentSibling = sibling;
    } else if (keepsSecondPart && secondPart) {
      paymentSibling = transaction.createPaymentSibling(
        crypto.randomUUID(),
        secondPart.accountId,
        secondPart.amount,
        crypto.randomUUID(),
      );
      posting.add(paymentSibling);
    } else if (sibling) {
      // Разделение с людьми могло висеть на удаляемой части — операция та же, долги остаются при ней.
      await this.debtRepository.relinkSourceTransaction(sibling.id, transaction.id, manager);
      posting.remove(sibling);
    }

    await posting.commit();
    return { transaction, paymentSibling };
  }
}

/** Перевод, ставший расходом или доходом, требует обычной категории, а не служебной. */
function convertsTransferWithoutRegularCategory(transaction: Transaction, data: Changes): boolean {
  return (
    transaction.type.isTransfer() &&
    data.type !== undefined &&
    data.type !== 'transfer' &&
    (!data.categoryId || isServiceCategoryId(data.categoryId))
  );
}

function lacksDestination(transaction: Transaction): boolean {
  return transaction.type.isTransfer() && !(transaction.toAccountId && transaction.toAmountValue);
}

function assertCanHaveSecondPart(
  transaction: Transaction,
  sibling: Transaction | null,
  data: Changes,
): void {
  const type = data.type ?? transaction.typeValue;
  if (type !== 'income' && type !== 'expense') {
    throw new BadRequestException(
      'A transaction paid from two accounts must stay income or expense',
    );
  }
  const debtId = data.debtId !== undefined ? data.debtId : transaction.debtId;
  if ((data.isDebtRelated ?? transaction.isDebtRelated) || debtId) {
    throw new BadRequestException('Debt-related transactions cannot be paid from two accounts');
  }
  const accountId = data.accountId ?? transaction.accountId;
  if ((data.secondPart?.accountId ?? sibling?.accountId) === accountId) {
    throw new BadRequestException('Both parts of a payment must use different accounts');
  }
}
