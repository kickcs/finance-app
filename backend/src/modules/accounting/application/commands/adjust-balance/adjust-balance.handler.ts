import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdjustBalanceCommand } from './adjust-balance.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import { currencyDecimals } from '../../../../../shared/domain/value-objects';
import { PostingService } from '../../posting';
import { toTransactionResponse } from '../../helpers/to-transaction-response';

@CommandHandler(AdjustBalanceCommand)
export class AdjustBalanceHandler implements ICommandHandler<AdjustBalanceCommand> {
  constructor(
    private readonly posting: PostingService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: AdjustBalanceCommand) {
    const { userId, accountId, targetBalance, currency, date, description } = command;

    return this.dataSource.transaction(async (manager) => {
      const posting = this.posting.open(userId, manager);
      const diff = targetBalance - (await posting.balanceOf(accountId, currency));

      // Разница меньше младшего разряда валюты (копейки, сатоши) — корректировать нечего
      if (Math.abs(diff) < 10 ** -currencyDecimals(currency)) {
        throw new BadRequestException('Balance is already correct');
      }

      const transaction = Transaction.createAdjustment(
        crypto.randomUUID(),
        userId,
        accountId,
        Math.abs(diff),
        currency,
        date,
        diff < 0,
        description,
      );
      posting.add(transaction);
      await posting.commit();
      return toTransactionResponse(transaction);
    });
  }
}
