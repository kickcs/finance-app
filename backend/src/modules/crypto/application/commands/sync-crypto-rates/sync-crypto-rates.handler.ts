import { CommandBus, CommandHandler, ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { SyncCryptoRatesCommand } from './sync-crypto-rates.command';
import {
  CRYPTO_CATALOG_PROVIDER,
  ICryptoCatalogProvider,
} from '../../../domain/crypto-catalog.provider';
import { cryptoCurrencyFromQuote } from '../../../domain/crypto-currency';
import { catalogIdFromCryptoKey, cryptoKeyFromCatalogId } from '../../../domain/crypto-key';
import {
  CRYPTO_CURRENCY_REPOSITORY,
  ICryptoCurrencyRepository,
} from '../../../domain/repositories/crypto-currency.repository.interface';
import { UpsertRateCommand } from '../../../../exchange/application/commands/upsert-rate/upsert-rate.command';
import { GetCurrenciesInUseQuery } from '../../../../accounting/application/queries/get-currencies-in-use/get-currencies-in-use.query';
import { USD } from '../../services/crypto-currency.response';

export interface SyncCryptoRatesResult {
  requested: number;
  updated: number;
}

@CommandHandler(SyncCryptoRatesCommand)
export class SyncCryptoRatesHandler implements ICommandHandler<SyncCryptoRatesCommand> {
  private readonly logger = new Logger(SyncCryptoRatesHandler.name);

  constructor(
    @Inject(CRYPTO_CATALOG_PROVIDER)
    private readonly provider: ICryptoCatalogProvider,
    @Inject(CRYPTO_CURRENCY_REPOSITORY)
    private readonly repository: ICryptoCurrencyRepository,
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  /** Недоступность источника пробрасывается: прежние курсы и их время остаются как были. */
  async execute(): Promise<SyncCryptoRatesResult> {
    const currencies = await this.queryBus.execute<GetCurrenciesInUseQuery, string[]>(
      new GetCurrenciesInUseQuery(),
    );
    const ids = [
      ...new Set(currencies.map(catalogIdFromCryptoKey).filter((id): id is string => !!id)),
    ];
    if (ids.length === 0) return { requested: 0, updated: 0 };

    const quotes = await this.provider.fetchQuotes(ids);
    for (const quote of quotes) {
      await this.commandBus.execute(
        new UpsertRateCommand(cryptoKeyFromCatalogId(quote.id), USD, quote.usdPrice),
      );
      await this.repository.save(cryptoCurrencyFromQuote(quote));
    }

    const missing = ids.length - quotes.length;
    if (missing > 0) this.logger.warn(`No crypto rate for ${missing} of ${ids.length} currencies`);
    return { requested: ids.length, updated: quotes.length };
  }
}
