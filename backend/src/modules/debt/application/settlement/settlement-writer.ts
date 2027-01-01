import { randomUUID } from 'crypto';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { CreateTransactionCommand } from '../../../accounting/application/commands/create-transaction/create-transaction.command';
import { AlreadyRecordedException } from '../linked-records';
import type { WriterDeps } from './settlement-deps';

export interface SettlementRecordInput {
  accountId: string;
  categoryId: string;
  amount: number;
  currency: string;
  type: 'income' | 'expense';
  date: Date;
  description: string;
  isDebtRelated: boolean;
  debtId?: string;
  isInformational?: boolean;
}

/**
 * Единственное место, где записи расчёта получают `settlement_id`: все записи
 * одного платежа или зачёта идут через один писатель и одну транзакцию БД.
 */
export class SettlementWriter {
  private constructor(
    private readonly deps: WriterDeps,
    readonly manager: EntityManager,
    readonly userId: string,
    readonly settlementId: string,
  ) {}

  /**
   * Открывать до замков на долги: `key` запирается первым. Занятый ключ — 409 с записанным, в том
   * числе своим же Расчётом: повтор ничего не пишет.
   */
  static async open(
    deps: WriterDeps,
    manager: EntityManager,
    userId: string,
    key?: string,
  ): Promise<SettlementWriter> {
    const recorded = await deps.recordKeys.claim([key], userId, manager);
    if (recorded) throw new AlreadyRecordedException(recorded);
    return new SettlementWriter(deps, manager, userId, key ?? randomUUID());
  }

  /** Создаёт запись расчёта и возвращает её id. */
  async record(input: SettlementRecordInput): Promise<string> {
    const created = await this.deps.commandBus.execute<CreateTransactionCommand, { id: string }>(
      new CreateTransactionCommand(
        {
          ...input,
          isInformational: input.isInformational ?? false,
          userId: this.userId,
          settlementId: this.settlementId,
        },
        this.manager,
      ),
    );
    return created.id;
  }

  /** Сохраняет долг в той же транзакции, что и записи расчёта. */
  async saveDebt(debt: Debt): Promise<void> {
    await this.deps.debtRepository.save(debt, this.manager);
  }
}
