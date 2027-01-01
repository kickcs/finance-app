import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  ACCOUNT_BALANCE_REPOSITORY,
  type IAccountBalanceRepository,
} from '../../../accounting/domain/repositories/account-balance.repository.interface';
import {
  cardSeries,
  findDivergence,
  isHidden,
  RECONCILED_DAYS,
  type CardNotification,
  type Divergence,
} from '../../domain/divergence';
import type { MappedCard } from '../../domain/models';
import {
  CARD_MAPPING_REPOSITORY,
  type ICardMappingRepository,
} from '../../domain/repositories/card-mapping.repository.interface';
import {
  IMPORTED_TRANSACTION_REPOSITORY,
  type IImportedTransactionRepository,
} from '../../domain/repositories/imported-transaction.repository.interface';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AccountDivergence extends Divergence {
  accountId: string;
  isHidden: boolean;
}

/** Сверяет остатки счетов с теми, что банк прислал в уведомлениях. */
@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(CARD_MAPPING_REPOSITORY) private readonly cardRepo: ICardMappingRepository,
    @Inject(IMPORTED_TRANSACTION_REPOSITORY)
    private readonly importedRepo: IImportedTransactionRepository,
    @Inject(ACCOUNT_BALANCE_REPOSITORY)
    private readonly balanceRepo: IAccountBalanceRepository,
  ) {}

  /** Не больше одного на счёт. Последовательно: транзакция БД идёт по одному соединению. */
  async divergences(
    userId: string,
    { accountId, manager }: { accountId?: string; manager?: EntityManager } = {},
  ): Promise<AccountDivergence[]> {
    const cards = (await this.cardRepo.findMapped(userId, manager)).filter(
      (card) => accountId === undefined || card.accountId === accountId,
    );
    if (cards.length === 0) return [];

    const since = new Date(Date.now() - RECONCILED_DAYS * DAY_MS);
    const notifications = await this.importedRepo.findCardNotifications(userId, since, manager);
    const found: AccountDivergence[] = [];
    for (const id of new Set(cards.map((card) => card.accountId))) {
      const ofAccount = cards.filter((card) => card.accountId === id);
      const divergence = await this.check(id, ofAccount, notifications, since, manager);
      if (divergence) found.push(divergence);
    }
    return found;
  }

  private async check(
    accountId: string,
    cards: MappedCard[],
    notifications: CardNotification[],
    since: Date,
    manager?: EntityManager,
  ): Promise<AccountDivergence | null> {
    const series = cardSeries(
      notifications.filter(({ cardMask }) => cards.some((card) => card.cardMask === cardMask)),
      since,
    );
    if (!series) return null;

    const app = await this.balanceRepo.findHistory(accountId, series.currency, since, manager);
    const divergence = app && findDivergence(series, app);
    if (!divergence) return null;
    const card = cards.find(({ cardMask }) => cardMask === divergence.cardMask);
    return { ...divergence, accountId, isHidden: isHidden(divergence, card?.hidden ?? null) };
  }
}
