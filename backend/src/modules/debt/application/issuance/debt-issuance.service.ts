import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';
import { DomainEventPublisher } from '../../../../shared';
import type { toTransactionResponse } from '../../../accounting/application/helpers/to-transaction-response';
import { GetTransactionByIdQuery } from '../../../accounting/application/queries/get-transaction-by-id/get-transaction-by-id.query';
import type { Debt } from '../../domain/aggregates/debt';
import { DEBT_REPOSITORY, IDebtRepository } from '../../domain/repositories';
import type { ChangeSplitCommand } from '../commands/change-split/change-split.command';
import type { CreateDebtCommand } from '../commands/create-debt/create-debt.command';
import type { IssueDebtCommand } from '../commands/issue-debt/issue-debt.command';
import type { SplitExpenseCommand } from '../commands/split-expense/split-expense.command';
import type { UpdateDebtCommand } from '../commands/update-debt/update-debt.command';
import { AlreadyRecordedException, LinkedRecordsService } from '../linked-records';
import { DebtResponseMapper, type DebtResponseDto } from '../mappers/debt-response.mapper';
import { DebtSettlementService } from '../settlement';
import { changeSplit } from './change-split';
import { editDebt } from './edit-debt';
import type { IssuanceDeps } from './issuance-deps';
import { issueDebt, recordDebt } from './issue-debt';
import { RecordedOtherwise } from './recorded-otherwise';
import { splitExpense } from './split-expense';

type TransactionResponse = ReturnType<typeof toTransactionResponse>;

export interface IssueDebtResultDto {
  debt: DebtResponseDto;
  transaction: TransactionResponse | null;
}

export interface SplitExpenseResultDto {
  transaction: TransactionResponse;
  debts: DebtResponseDto[];
}

/**
 * Появление и правка Долга вместе с деньгами за ним: операция выдачи, комиссия, расход, из которого
 * выделены доли. Каждый вызов — одна транзакция БД, и порядок замков везде один: долги, операции, счета.
 */
@Injectable()
export class DebtIssuanceService {
  private readonly deps: IssuanceDeps;

  constructor(
    @Inject(DEBT_REPOSITORY) debtRepository: IDebtRepository,
    commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    dataSource: DataSource,
    linkedRecords: LinkedRecordsService,
    settlement: DebtSettlementService,
    private readonly eventPublisher: DomainEventPublisher,
  ) {
    this.deps = { debtRepository, commandBus, dataSource, linkedRecords, settlement };
  }

  async issue(command: IssueDebtCommand): Promise<IssueDebtResultDto> {
    const debt = await this.orRecorded(command.userId, issueDebt(this.deps, command));
    await this.eventPublisher.publishEvents(debt);
    return {
      debt: DebtResponseMapper.toResponse(debt),
      transaction: debt.transactionId
        ? await this.findTransaction(debt.transactionId, command.userId)
        : null,
    };
  }

  /** Долг без своей операции или с операцией, которую клиент записал сам. */
  async record(command: CreateDebtCommand): Promise<DebtResponseDto> {
    const debt = await recordDebt(this.deps, command);
    await this.eventPublisher.publishEvents(debt);
    return DebtResponseMapper.toResponse(debt);
  }

  async edit(command: UpdateDebtCommand): Promise<DebtResponseDto> {
    return DebtResponseMapper.toResponse(await editDebt(this.deps, command));
  }

  async split(command: SplitExpenseCommand): Promise<SplitExpenseResultDto> {
    const debts = await this.orRecorded(command.userId, splitExpense(this.deps, command));
    return this.splitResponse(command.expense.id, command.userId, debts);
  }

  async changeSplit(command: ChangeSplitCommand): Promise<SplitExpenseResultDto> {
    const debts = await changeSplit(this.deps, command);
    return this.splitResponse(command.transactionId, command.userId, debts);
  }

  private async orRecorded<T>(userId: string, written: Promise<T>): Promise<T> {
    try {
      return await written;
    } catch (error) {
      if (!(error instanceof RecordedOtherwise)) throw error;
      const { transactionId, debts } = error;
      throw new AlreadyRecordedException(
        transactionId ? await this.findTransaction(transactionId, userId) : null,
        debts,
      );
    }
  }

  private async splitResponse(
    transactionId: string,
    userId: string,
    debts: Debt[],
  ): Promise<SplitExpenseResultDto> {
    for (const debt of debts) await this.eventPublisher.publishEvents(debt);
    return {
      transaction: await this.loadTransaction(transactionId, userId),
      debts: DebtResponseMapper.toResponseList(debts),
    };
  }

  /** Операцию закрытого долга могли удалить: повтор выдачи всё равно отвечает долгом. */
  private async findTransaction(id: string, userId: string): Promise<TransactionResponse | null> {
    try {
      return await this.loadTransaction(id, userId);
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  private loadTransaction(id: string, userId: string): Promise<TransactionResponse> {
    return this.queryBus.execute(new GetTransactionByIdQuery(id, userId));
  }
}
