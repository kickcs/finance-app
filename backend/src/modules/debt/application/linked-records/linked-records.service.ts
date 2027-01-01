import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { DEBT_REPOSITORY, IDebtRepository } from '../../domain/repositories';
import type { Transaction } from '../../../accounting/domain/aggregates/transaction';
import type { UpdateTransactionCommand } from '../../../accounting/application/commands/update-transaction/update-transaction.command';
import {
  ALL_DEBT_CATEGORY_IDS,
  DEBT_CATEGORY_IDS,
  INFORMATIONAL_ONLY_CATEGORY_IDS,
} from '../../../accounting/domain/constants/default-categories';
import { changeAmount, changeDirection } from '../change-debt';
import { DEBTS_OF_RECORDS_SQL, DEBTS_UNDER_KEY_SQL } from './debt-links';
import { assertSharesFit, sumOf } from './shares';

type RecordChanges = UpdateTransactionCommand['data'];
type RecordKey = Pick<Transaction, 'id' | 'paymentGroupId'>;

const SETTLEMENT_RECORD_LOCKED =
  'Запись расчёта по долгу меняется со стороны долга: отмените расчёт и проведите заново';

/** Долги, на которых держится комиссия: массовое удаление запирает их до самих записей. */
export interface LockedFees {
  removed(recordIds: readonly string[]): Promise<void>;
}

/**
 * Чем запись истории связана с Долгом и что с ней можно. Правка и удаление записи сначала
 * запирают её долги (`lock`), потом саму запись, потом спрашивают разрешения — и Долг меняется
 * в той же транзакции.
 */
@Injectable()
export class LinkedRecordsService {
  constructor(
    @Inject(DEBT_REPOSITORY)
    private readonly debtRepository: IDebtRepository,
  ) {}

  /**
   * Расчёт, который уходит вместе с записью: поодиночке его записи не удаляют. `null` — запись
   * удаляется сама. Отметка без расчёта не удаляется: снять расчёт целиком нечем.
   */
  settlementToReverse(record: Transaction): string | null {
    if (record.settlementId) return record.settlementId;
    if (INFORMATIONAL_ONLY_CATEGORY_IDS.includes(record.categoryId)) {
      throw new BadRequestException(
        'Запись зачёта, прощения или отработки нельзя удалить — отмените её со стороны долга',
      );
    }
    return null;
  }

  async lock(record: RecordKey, userId: string, manager: EntityManager): Promise<LinkedDebts> {
    const recordIds = await partsOf(record, manager);
    const debtIds = await debtIdsOf(recordIds, userId, manager);
    const debts = await this.debtRepository.findByIdsForUpdate(debtIds, userId, manager);
    return new LinkedDebts(this.debtRepository, manager, userId, recordIds, debts);
  }

  /** Долги под id клиента; `record` — операция с этим id, если она есть. */
  async debtsUnder(
    key: string,
    record: RecordKey | null,
    userId: string,
    manager: EntityManager,
  ): Promise<Debt[]> {
    const parts = record ? await partsOf(record, manager) : [];
    const rows = await manager.query<{ id: string }[]>(DEBTS_UNDER_KEY_SQL, [key, parts]);
    const debts = await this.debtRepository.findByIds(
      rows.map((row) => row.id),
      manager,
    );
    if (debts.some((debt) => debt.userId !== userId)) {
      throw new ConflictException('Долг с таким id уже есть');
    }
    return debts;
  }

  async lockFees(userId: string, manager: EntityManager): Promise<LockedFees> {
    const rows = await manager.query<{ id: string }[]>(
      'SELECT id FROM debts WHERE user_id = $1 AND fee_transaction_id IS NOT NULL',
      [userId],
    );
    const ids = rows.map((row) => row.id);
    const debts = await this.debtRepository.findByIdsForUpdate(ids, userId, manager);
    return {
      removed: async (recordIds) => {
        const removed = new Set(recordIds);
        for (const debt of debts) {
          if (!debt.feeTransactionId || !removed.has(debt.feeTransactionId)) continue;
          debt.setFee(0, null);
          await this.debtRepository.save(debt, manager);
        }
      },
    };
  }
}

/** Долги записи под замком до конца транзакции. Ответ спрашивают, когда заперта и сама запись. */
export class LinkedDebts {
  constructor(
    private readonly debtRepository: IDebtRepository,
    private readonly manager: EntityManager,
    private readonly userId: string,
    private readonly recordIds: readonly string[],
    private readonly debts: readonly Debt[],
  ) {}

  /** Долги, выделенные из этого расхода. */
  get participants(): Debt[] {
    return this.debts.filter((debt) => this.isMine(debt.sourceTransactionId));
  }

  /** За записью стоит сам Долг, а не доли участников: выдача, комиссия, платёж. */
  get isDebtRecord(): boolean {
    return this.debts.some((debt) => !this.isMine(debt.sourceTransactionId));
  }

  /** Отказ 400/409 или правка, повторённая на Долге. Вызывать до правки самой записи. */
  async edit(record: Transaction, sibling: Transaction | null, data: RecordChanges): Promise<void> {
    if (record.isInformational) {
      throw new BadRequestException('Информационную запись изменить нельзя');
    }
    await this.assertSameDebts();
    if (this.isSettlement(record) && changesMoney(record, data)) {
      throw new BadRequestException(SETTLEMENT_RECORD_LOCKED);
    }

    for (const debt of this.debts) {
      if (debt.transactionId === record.id) editIssue(debt, record, data);
      else if (debt.feeTransactionId === record.id) editFee(debt, record, data);
      else continue;
      await this.debtRepository.save(debt, this.manager);
    }
    await this.editSplit(record, sibling, data);
  }

  /** Отказ, пока за записью стоит открытый Долг; комиссия с Долга снимается. */
  async remove(): Promise<void> {
    await this.assertSameDebts();
    const holdsRecord = (debt: Debt) =>
      this.isMine(debt.transactionId) || this.isMine(debt.sourceTransactionId);
    if (this.debts.some((debt) => !debt.isClosed && holdsRecord(debt))) {
      throw new BadRequestException(
        'Нельзя удалить транзакцию, пока есть связанные открытые долги. Сначала закройте долги.',
      );
    }
    for (const debt of this.debts) {
      if (!this.isMine(debt.feeTransactionId)) continue;
      debt.setFee(0, null);
      await this.debtRepository.save(debt, this.manager);
    }
  }

  private async editSplit(
    record: Transaction,
    sibling: Transaction | null,
    data: RecordChanges,
  ): Promise<void> {
    const { participants } = this;
    if (participants.length === 0) return;

    if (differs(data.type, record.typeValue) || differs(data.currency, record.currency)) {
      throw new BadRequestException(
        'Расход разделён с людьми: его тип и валюту изменить нельзя, сначала уберите участников',
      );
    }

    const second = data.secondPart === undefined ? sibling?.amountValue : data.secondPart?.amount;
    const shares = sumOf(
      participants.map((debt) => debt.totalAmountValue),
      record.currency,
    );
    assertSharesFit(
      { total: (data.amount ?? record.amountValue) + (second ?? 0), shares },
      record.currency,
      { total: record.amountValue + (sibling?.amountValue ?? 0), shares },
    );

    const accountId = data.accountId ?? record.accountId;
    const secondAccountId = data.secondPart === null ? accountId : data.secondPart?.accountId;
    for (const debt of participants) {
      const ofSibling = sibling !== null && debt.sourceTransactionId === sibling.id;
      const before = ofSibling ? sibling.accountId : record.accountId;
      const after = ofSibling ? (secondAccountId ?? before) : accountId;
      const moved = debt.accountId === before && before !== after;
      const redated = changesDate(data.date, record.date);
      if (!moved && !redated) continue;
      debt.update({
        ...(moved ? { accountId: after } : {}),
        ...(redated ? { createdAt: data.date } : {}),
      });
      await this.debtRepository.save(debt, this.manager);
    }
  }

  /** Платёж, зачёт, закрытие: остаток Долга считается по этой записи. */
  private isSettlement(record: Transaction): boolean {
    if (record.settlementId) return true;
    return this.debts.some(
      (debt) =>
        debt.closeTransactionId === record.id ||
        (debt.id === record.debtId && debt.transactionId !== record.id),
    );
  }

  private isMine(recordId: string | null): boolean {
    return recordId !== null && this.recordIds.includes(recordId);
  }

  /** Пока ждали замок записи, за ней мог появиться Долг: запереть его теперь — нарушить порядок. */
  private async assertSameDebts(): Promise<void> {
    const known = new Set(this.debts.map((debt) => debt.id));
    const current = await debtIdsOf(this.recordIds, this.userId, this.manager);
    if (current.some((id) => !known.has(id))) {
      throw new ConflictException('Операция только что изменилась, повторите действие');
    }
  }
}

function editIssue(debt: Debt, record: Transaction, data: RecordChanges): void {
  const unlinks = differs(data.debtId, debt.id) || data.isDebtRelated === false;
  if (unlinks || differs(data.currency, record.currency) || data.secondPart) {
    throw new BadRequestException(
      'Это запись выдачи долга: валюту и связь с долгом изменить нельзя',
    );
  }

  const type = data.type ?? record.typeValue;
  const categoryId = data.categoryId ?? record.categoryId;
  if (type !== record.typeValue || categoryId !== record.categoryId) {
    const given = type === 'expense' && categoryId === DEBT_CATEGORY_IDS.GIVEN;
    const taken = type === 'income' && categoryId === DEBT_CATEGORY_IDS.TAKEN;
    if (!given && !taken) {
      throw new BadRequestException('Это запись выдачи долга: её категорию изменить нельзя');
    }
    changeDirection(debt, given ? 'given' : 'taken');
  }

  if (data.amount !== undefined && data.amount !== record.amountValue) {
    changeAmount(debt, data.amount);
  }
  debt.update({
    ...(differs(data.accountId, record.accountId) ? { accountId: data.accountId } : {}),
    ...(changesDate(data.date, record.date) ? { createdAt: data.date } : {}),
  });
}

function editFee(debt: Debt, record: Transaction, data: RecordChanges): void {
  if (
    differs(data.type, record.typeValue) ||
    differs(data.currency, record.currency) ||
    data.secondPart
  ) {
    throw new BadRequestException(
      'Это комиссия долга: изменить её тип и валюту или разбить оплату на два счёта нельзя',
    );
  }
  if (data.amount !== undefined) debt.setFee(data.amount, record.id);
}

/** «Меняет» — значение пришло и отличается от сохранённого: форма присылает запись целиком. */
function changesMoney(record: Transaction, data: RecordChanges): boolean {
  const isDebtCategory = (id: string) => ALL_DEBT_CATEGORY_IDS.includes(id);
  const movesCategory =
    data.categoryId !== undefined &&
    data.categoryId !== record.categoryId &&
    (isDebtCategory(record.categoryId) || isDebtCategory(data.categoryId));
  return (
    movesCategory ||
    differs(data.amount, record.amountValue) ||
    differs(data.currency, record.currency) ||
    differs(data.type, record.typeValue) ||
    differs(data.debtId, record.debtId) ||
    differs(data.isDebtRelated, record.isDebtRelated) ||
    // `null` убирает вторую часть, а у записи расчёта её не бывает — убирать нечего.
    !!data.secondPart
  );
}

function differs<T>(next: T | undefined, current: T): boolean {
  return next !== undefined && next !== current;
}

function changesDate(next: Date | undefined, current: Date): boolean {
  return next !== undefined && next.getTime() !== current.getTime();
}

/** Запись и, при оплате с двух счетов, вторая её часть: долги могут висеть на любой. */
async function partsOf(record: RecordKey, manager: EntityManager): Promise<string[]> {
  if (!record.paymentGroupId) return [record.id];
  const rows = await manager.query<{ id: string }[]>(
    'SELECT id FROM transactions WHERE payment_group_id = $1',
    [record.paymentGroupId],
  );
  return [...new Set([record.id, ...rows.map((row) => row.id)])];
}

async function debtIdsOf(
  recordIds: readonly string[],
  userId: string,
  manager: EntityManager,
): Promise<string[]> {
  const rows = await manager.query<{ id: string }[]>(DEBTS_OF_RECORDS_SQL, [userId, recordIds]);
  return rows.map((row) => row.id);
}
