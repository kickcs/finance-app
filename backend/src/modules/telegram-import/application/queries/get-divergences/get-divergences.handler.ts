import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import {
  type AccountDivergence,
  ReconciliationService,
} from '../../reconciliation/reconciliation.service';
import { GetDivergencesQuery } from './get-divergences.query';

function toResponse(divergence: AccountDivergence) {
  return {
    accountId: divergence.accountId,
    cardMask: divergence.cardMask,
    currency: divergence.currency,
    bankBalance: divergence.bankBalance,
    appBalance: divergence.appBalance,
    difference: divergence.difference,
    pendingCount: divergence.pendingCount,
    lastMatchedAt: divergence.lastMatchedAt?.toISOString() ?? null,
    divergedAt: divergence.divergedAt.toISOString(),
    divergedMerchant: divergence.divergedMerchant,
  };
}

@QueryHandler(GetDivergencesQuery)
export class GetDivergencesHandler implements IQueryHandler<GetDivergencesQuery> {
  constructor(private readonly reconciliation: ReconciliationService) {}

  async execute({ userId }: GetDivergencesQuery) {
    const divergences = await this.reconciliation.divergences(userId);
    return { items: divergences.filter(({ isHidden }) => !isHidden).map(toResponse) };
  }
}
