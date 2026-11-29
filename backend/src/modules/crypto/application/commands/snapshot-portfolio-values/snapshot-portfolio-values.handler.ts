import { CommandHandler, ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { SnapshotPortfolioValuesCommand } from './snapshot-portfolio-values.command';
import {
  IPortfolioHistoryRepository,
  PORTFOLIO_HISTORY_REPOSITORY,
} from '../../../domain/repositories/portfolio-history.repository.interface';
import { GetPortfolioQuery } from '../../queries/get-portfolio/get-portfolio.query';
import type { PortfolioResponse } from '../../queries/get-portfolio/portfolio.response';
import { GetCryptoHoldersQuery } from '../../../../accounting/application/queries/get-crypto-holders/get-crypto-holders.query';
import { GetProfileQuery } from '../../../../identity/application/queries/get-profile/get-profile.query';
import { formatDateInTz } from '../../../../../shared/utils/date';

export interface SnapshotPortfolioValuesResult {
  saved: number;
  failed: number;
}

@CommandHandler(SnapshotPortfolioValuesCommand)
export class SnapshotPortfolioValuesHandler implements ICommandHandler<SnapshotPortfolioValuesCommand> {
  private readonly logger = new Logger(SnapshotPortfolioValuesHandler.name);

  constructor(
    private readonly queryBus: QueryBus,
    @Inject(PORTFOLIO_HISTORY_REPOSITORY)
    private readonly history: IPortfolioHistoryRepository,
  ) {}

  /** Стоимость берётся тем же расчётом, что и `GET /crypto/portfolio`; сбой одного не держит остальных. */
  async execute({ at }: SnapshotPortfolioValuesCommand): Promise<SnapshotPortfolioValuesResult> {
    const userIds = await this.queryBus.execute<GetCryptoHoldersQuery, string[]>(
      new GetCryptoHoldersQuery(),
    );
    let saved = 0;
    for (const userId of userIds) {
      try {
        const [portfolio, profile] = await Promise.all([
          this.queryBus.execute<GetPortfolioQuery, PortfolioResponse>(
            new GetPortfolioQuery(userId),
          ),
          this.queryBus.execute<GetProfileQuery, { timezone: string }>(new GetProfileQuery(userId)),
        ]);
        // Без курса часть монет выпала бы из итога, и на графике появился бы ложный провал.
        if (portfolio.isIncomplete) {
          this.logger.warn(`Portfolio snapshot skipped for ${userId}: some rates are missing`);
          continue;
        }
        await this.history.save(userId, {
          date: formatDateInTz(at, profile.timezone),
          usdValue: portfolio.totalUsdValue,
        });
        saved++;
      } catch (error) {
        this.logger.warn(
          `Portfolio snapshot failed for ${userId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        );
      }
    }
    return { saved, failed: userIds.length - saved };
  }
}
