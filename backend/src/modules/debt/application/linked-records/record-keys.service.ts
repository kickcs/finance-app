import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { EntityManager } from 'typeorm';
import type { toTransactionResponse } from '../../../accounting/application/helpers/to-transaction-response';
import { GetTransactionByIdQuery } from '../../../accounting/application/queries/get-transaction-by-id/get-transaction-by-id.query';
import { DEBT_CATEGORY_IDS } from '../../../accounting/domain/constants/default-categories';
import type { Debt } from '../../domain/aggregates/debt';
import { DEBT_REPOSITORY, IDebtRepository } from '../../domain/repositories';
import { DebtResponseMapper } from '../mappers/debt-response.mapper';
import { findRecord, findSettlementRecords, type LedgerRecord } from '../record-locks';
import { LinkedRecordsService } from './linked-records.service';

type TransactionResponse = ReturnType<typeof toTransactionResponse>;

/** Что уже записано под id клиента: операция, Долг или Расчёт. */
export interface Recorded {
  /** Операция с этим id; у Расчёта — первый платёж, а без движения денег `null`. */
  transaction: TransactionResponse | null;
  debts: Debt[];
  settlementId: string | null;
}

/** Под id клиента уже записано другое: клиент показывает записанное, а не пишет второй раз. */
export class AlreadyRecordedException extends ConflictException {
  constructor({ transaction, debts, settlementId }: Recorded) {
    super({
      code: 'ALREADY_RECORDED',
      message: 'Эта запись уже сделана в другом виде',
      recorded: { transaction, debts: DebtResponseMapper.toResponseList(debts), settlementId },
    });
  }
}

/** Операция сама по себе: не Расчёт, и Долгов за ней нет. */
export function plainTransactionOf(recorded: Recorded): TransactionResponse | null {
  return recorded.settlementId || recorded.debts.length > 0 ? null : recorded.transaction;
}

const PAYMENT_CATEGORY_IDS: readonly string[] = [
  DEBT_CATEGORY_IDS.RETURN_TO_ME,
  DEBT_CATEGORY_IDS.RETURN_FROM_ME,
];

/**
 * Ключ повтора — id, который придумал клиент. Один ключ называет операцию, Долг и Расчёт, а таблицы
 * и колонки у них разные, и проверку «уже записано» не защитит ни одна из них.
 */
@Injectable()
export class RecordKeysService {
  constructor(
    @Inject(DEBT_REPOSITORY)
    private readonly debtRepository: IDebtRepository,
    private readonly linkedRecords: LinkedRecordsService,
    private readonly queryBus: QueryBus,
  ) {}

  /**
   * Запирает ключи до конца транзакции и отдаёт записанное под первым занятым; `null` — все свободны.
   * Вызывать до замков на долги, операции и счета.
   */
  async claim(
    keys: readonly (string | null | undefined)[],
    userId: string,
    manager: EntityManager,
  ): Promise<Recorded | null> {
    const ids = keys.filter((key) => !!key) as string[];
    await this.lock(ids, manager);
    for (const id of new Set(ids)) {
      const recorded = await this.find(id, userId, manager);
      if (recorded) return recorded;
    }
    return null;
  }

  /** Только замок: записанное вызывающий проверяет сам. */
  async lock(keys: readonly string[], manager: EntityManager): Promise<void> {
    for (const key of [...new Set(keys)].sort()) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`record-key:${key}`]);
    }
  }

  private async find(
    key: string,
    userId: string,
    manager: EntityManager,
  ): Promise<Recorded | null> {
    const record = await findRecord(manager, key);
    const settled = await findSettlementRecords(manager, key);
    for (const { userId: owner } of record ? [record, ...settled] : settled) {
      if (owner !== userId) throw new ConflictException('Операция с таким id уже есть');
    }
    const debts =
      settled.length > 0
        ? await this.debtRepository.findByIds(debtIdsOf(settled), manager)
        : await this.linkedRecords.debtsUnder(key, record ?? null, userId, manager);
    if (!record && settled.length === 0 && debts.length === 0) return null;

    const main = record ?? settled.find((row) => PAYMENT_CATEGORY_IDS.includes(row.categoryId));
    return {
      transaction: main
        ? await this.queryBus.execute(new GetTransactionByIdQuery(main.id, userId, manager))
        : null,
      debts,
      settlementId: settled.length > 0 ? key : null,
    };
  }
}

function debtIdsOf(records: readonly LedgerRecord[]): string[] {
  return [...new Set(records.map((record) => record.debtId))].filter((id) => id !== null);
}
