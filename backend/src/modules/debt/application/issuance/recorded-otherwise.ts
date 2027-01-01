import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { findRecord, type LedgerRecord } from '../record-locks';

/** Под id клиента другая запись. Ответ собирает сервис: операцию он читает уже вне транзакции БД. */
export class RecordedOtherwise extends Error {
  constructor(
    readonly transactionId: string | null,
    readonly debts: Debt[],
  ) {
    super('ALREADY_RECORDED');
  }
}

/** Своя операция с id клиента; чужая — отказ без подробностей. */
export async function findUnderKey(
  manager: EntityManager,
  key: string,
  userId: string,
): Promise<LedgerRecord | null> {
  const record = await findRecord(manager, key);
  if (record && record.userId !== userId) {
    throw new ConflictException('Операция с таким id уже есть');
  }
  return record ?? null;
}
