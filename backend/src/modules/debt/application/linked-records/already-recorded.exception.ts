import { ConflictException } from '@nestjs/common';
import type { toTransactionResponse } from '../../../accounting/application/helpers/to-transaction-response';
import type { Debt } from '../../domain/aggregates/debt';
import { DebtResponseMapper } from '../mappers/debt-response.mapper';

/** Под id клиента уже записано другое: клиент показывает записанное, а не пишет второй раз. */
export class AlreadyRecordedException extends ConflictException {
  constructor(transaction: ReturnType<typeof toTransactionResponse> | null, debts: Debt[]) {
    super({
      code: 'ALREADY_RECORDED',
      message: 'Эта запись уже сделана в другом виде',
      recorded: { transaction, debts: DebtResponseMapper.toResponseList(debts) },
    });
  }
}
