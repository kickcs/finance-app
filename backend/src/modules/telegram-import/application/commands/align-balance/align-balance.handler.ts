import { ConflictException, Inject, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';
import { toTransactionResponse } from '../../../../accounting/application/helpers/to-transaction-response';
import { PostingService } from '../../../../accounting/application/posting';
import { Transaction } from '../../../../accounting/domain/aggregates/transaction';
import {
  AlreadyRecordedException,
  plainTransactionOf,
  RecordKeysService,
} from '../../../../debt/application/linked-records';
import {
  CARD_MAPPING_REPOSITORY,
  type ICardMappingRepository,
} from '../../../domain/repositories/card-mapping.repository.interface';
import { ReconciliationService } from '../../reconciliation/reconciliation.service';
import { AlignBalanceCommand } from './align-balance.command';

const ALIGNMENT_DESCRIPTION = 'Сверка с банком';

@CommandHandler(AlignBalanceCommand)
export class AlignBalanceHandler implements ICommandHandler<AlignBalanceCommand> {
  constructor(
    @Inject(CARD_MAPPING_REPOSITORY) private readonly cardRepo: ICardMappingRepository,
    private readonly reconciliation: ReconciliationService,
    private readonly posting: PostingService,
    private readonly recordKeys: RecordKeysService,
    private readonly dataSource: DataSource,
  ) {}

  async execute({ userId, cardMask, id, difference }: AlignBalanceCommand) {
    const card = await this.cardRepo.findByUserAndCard(userId, cardMask);
    if (!card) throw new NotFoundException('Карта не привязана к счёту');
    const { accountId } = card;

    return this.dataSource.transaction(async (manager) => {
      const recorded = await this.recordKeys.claim([id], userId, manager);
      if (recorded) {
        const transaction = plainTransactionOf(recorded);
        if (!transaction) throw new AlreadyRecordedException(recorded);
        return transaction;
      }

      // Под замком счёта: второе нажатие увидит уже выровненный остаток.
      const posting = this.posting.open(userId, manager);
      await posting.lock([accountId]);
      const found = await this.reconciliation.divergences(userId, { accountId, manager });
      const divergence = found.at(0);
      if (divergence?.cardMask !== cardMask || divergence.difference !== difference) {
        throw new ConflictException('Разница с банком изменилась');
      }

      const adjustment = Transaction.createAdjustment(
        id,
        userId,
        accountId,
        Math.abs(difference),
        divergence.currency,
        // Датой уведомления: с корректировкой «сейчас» оно так и осталось бы разошедшимся.
        divergence.checkedAt,
        difference < 0,
        ALIGNMENT_DESCRIPTION,
      );
      posting.add(adjustment);
      await posting.commit();
      return toTransactionResponse(adjustment);
    });
  }
}
