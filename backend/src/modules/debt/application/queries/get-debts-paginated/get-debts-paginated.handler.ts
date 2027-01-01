import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetDebtsPaginatedQuery } from './get-debts-paginated.query';
import { cursorOf, groupByPerson, groupsAfter } from './group-by-person';
import {
  IDebtRepository,
  DEBT_REPOSITORY,
} from '../../../domain/repositories/debt.repository.interface';
import type { Debt } from '../../../domain/aggregates/debt';
import { roundToCurrency } from '../../../../../shared/domain/value-objects';
import { DebtResponseMapper } from '../../mappers/debt-response.mapper';

@QueryHandler(GetDebtsPaginatedQuery)
export class GetDebtsPaginatedHandler implements IQueryHandler<GetDebtsPaginatedQuery> {
  constructor(
    @Inject(DEBT_REPOSITORY)
    private readonly debtRepository: IDebtRepository,
  ) {}

  async execute(query: GetDebtsPaginatedQuery) {
    const { userId, pageSize, status, currency, personName } = query;
    const { cursorPersonName, cursorDebtType, cursorCreatedAt } = query;

    // Долгов у человека сотни: группируются здесь, чтобы правило имени было одно с зачётом.
    const debts = (await this.debtRepository.findByUserId(userId, status)).filter(
      (debt) =>
        (!currency || debt.currency === currency) && (!personName || debt.isWith(personName)),
    );

    let groups = groupByPerson(debts);
    if (cursorCreatedAt && cursorPersonName !== undefined && cursorDebtType) {
      groups = groupsAfter(groups, {
        personName: cursorPersonName,
        debtType: cursorDebtType,
        createdAt: cursorCreatedAt,
      });
    }
    const page = groups.slice(0, pageSize);
    const hasMore = groups.length > pageSize;

    return {
      groups: page.map((group) => ({
        ...group,
        debts: DebtResponseMapper.toResponseList(group.debts),
      })),
      totalSummary: {
        totalGiven: remainingByCurrency(debts, 'given'),
        totalTaken: remainingByCurrency(debts, 'taken'),
      },
      nextCursor: hasMore ? cursorOf(page[page.length - 1]) : null,
      hasMore,
      totalDebtsCount: debts.length,
    };
  }
}

/** Остаток по валютам; скрытые долги в итог не входят. */
function remainingByCurrency(
  debts: readonly Debt[],
  debtType: 'given' | 'taken',
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const debt of debts) {
    if (debt.isPrivate || debt.debtTypeValue !== debtType) continue;
    const sum = (totals[debt.currency] ?? 0) + debt.remainingAmountValue;
    totals[debt.currency] = roundToCurrency(sum, debt.currency);
  }
  return totals;
}
