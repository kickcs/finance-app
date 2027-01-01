import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { ConflictException, ForbiddenException, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { UndoBulkUpdateCommand } from './undo-bulk-update.command';
import { bulkUndoKey, verifyBulkUndoToken, type BulkUndoRow } from '../../bulk/bulk-undo.token';
import { sameRowState, snapshotRow } from '../../bulk/bulk-row-state';
import { lockBulkOperations } from '../../bulk/bulk-user-lock';
import { PostingService } from '../../posting';
import type { Transaction } from '../../../domain/aggregates/transaction';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';

@CommandHandler(UndoBulkUpdateCommand)
export class UndoBulkUpdateHandler implements ICommandHandler<
  UndoBulkUpdateCommand,
  { restored: number }
> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly posting: PostingService,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async execute(command: UndoBulkUpdateCommand): Promise<{ restored: number }> {
    const { userId } = command;
    const payload = verifyBulkUndoToken(
      command.undoToken,
      bulkUndoKey(this.configService),
      new Date(),
    );
    if (payload.userId !== userId) {
      throw new ForbiddenException('Undo token was issued to another user');
    }

    await this.dataSource.transaction(async (manager) => {
      await lockBulkOperations(manager, userId);

      const { selected, changedMeanwhile } = await this.transactionRepository.findForBulk(
        userId,
        { kind: 'ids', ids: payload.rows.map((row) => row.id) },
        manager,
        { lock: true },
      );
      // «Вне правки» — значит, за операцией уже стоит Долг: прежний вид ему может не подойти.
      const byId = new Map(
        selected.filter((row) => !row.locked).map((row) => [row.transaction.id, row.transaction]),
      );

      // Сверка до первой записи: одна изменённая строка отменяет отмену целиком.
      const untouched = payload.rows.every((row) => {
        const current = byId.get(row.id);
        return current !== undefined && sameRowState(snapshotRow(current), row.after);
      });
      if (!untouched || changedMeanwhile) {
        throw new ConflictException(
          'Операции уже изменились после правки, поэтому отменить её нельзя',
        );
      }

      const posting = this.posting.open(userId, manager);
      for (const row of payload.rows) {
        const transaction = byId.get(row.id)!;
        posting.edit(transaction, () => {
          restoreRow(transaction, row);
        });
      }
      await posting.commit();
    });

    return { restored: payload.rows.length };
  }
}

/** Возвращает поля, которые меняла массовая правка; сумма и валюта правкой не менялись. */
function restoreRow(transaction: Transaction, { before, usdValue }: BulkUndoRow): void {
  const snapshot = usdValue === undefined ? transaction.usdValue : usdValue;
  // Из пары выходят до правки, в пару возвращаются после: агрегат пускает в неё только доход и расход.
  if (before.paymentGroupId === null) transaction.leavePaymentGroup();
  transaction.update({
    categoryId: before.categoryId,
    accountId: before.accountId,
    description: before.description,
    type: before.type,
    isDebtRelated: before.isDebtRelated,
    toAccountId: before.toAccountId,
    toAmount: before.toAmount,
    toCurrency: before.toCurrency,
  });
  if (before.paymentGroupId !== null) transaction.joinPaymentGroup(before.paymentGroupId);
  // Прежний курс, а не сегодняшний: операция та же, что до правки.
  transaction.revalue(snapshot);
}
