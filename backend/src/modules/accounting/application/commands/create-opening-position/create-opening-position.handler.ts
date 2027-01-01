import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateOpeningPositionCommand } from './create-opening-position.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import { PostingService } from '../../posting';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import { roundSnapshot } from '../../../../crypto/application/services/usd-valuation.service';
import { OPENING_POSITION_CATEGORY_ID } from '../../../domain/constants/default-categories';
import {
  AlreadyRecordedException,
  plainTransactionOf,
  RecordKeysService,
} from '../../../../debt/application/linked-records';
import { catalogIdFromCryptoKey } from '../../../../crypto/domain/crypto-key';

@CommandHandler(CreateOpeningPositionCommand)
export class CreateOpeningPositionHandler implements ICommandHandler<CreateOpeningPositionCommand> {
  constructor(
    private readonly posting: PostingService,
    private readonly recordKeys: RecordKeysService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: CreateOpeningPositionCommand) {
    const { id, userId, accountId, amount, date, description } = command;
    const currency = command.currency.trim().toUpperCase();
    if (catalogIdFromCryptoKey(currency) === null) {
      throw new BadRequestException('Начальная позиция бывает только в криптовалюте');
    }

    const usdValue = command.usdValue === null ? null : roundSnapshot(command.usdValue);
    const transaction = Transaction.createOpeningPosition(
      id ?? crypto.randomUUID(),
      userId,
      accountId,
      amount,
      currency,
      date,
      usdValue,
      description,
    );

    return this.dataSource.transaction(async (manager) => {
      const recorded = await this.recordKeys.claim([id], userId, manager);
      if (recorded) {
        const position = plainTransactionOf(recorded);
        if (position?.categoryId !== OPENING_POSITION_CATEGORY_ID) {
          throw new AlreadyRecordedException(recorded);
        }
        return position;
      }

      // Валюты на счёте может ещё не быть: так крипту и добавляют в существующий счёт.
      const posting = this.posting.open(userId, manager);
      posting.add(transaction);
      await posting.commit();
      return toTransactionResponse(transaction);
    });
  }
}
