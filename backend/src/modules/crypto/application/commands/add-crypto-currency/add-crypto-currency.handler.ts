import { CommandBus, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AddCryptoCurrencyCommand } from './add-crypto-currency.command';
import {
  CRYPTO_CATALOG_PROVIDER,
  CryptoProviderUnavailableError,
  CryptoQuote,
  ICryptoCatalogProvider,
} from '../../../domain/crypto-catalog.provider';
import {
  CryptoCurrency,
  cryptoCurrencyFromCoin,
  cryptoCurrencyFromQuote,
} from '../../../domain/crypto-currency';
import { cryptoKeyFromCatalogId } from '../../../domain/crypto-key';
import {
  CRYPTO_CURRENCY_REPOSITORY,
  ICryptoCurrencyRepository,
} from '../../../domain/repositories/crypto-currency.repository.interface';
import {
  EXCHANGE_RATE_CACHE,
  IExchangeRateCache,
} from '../../../../exchange/application/services/exchange-rate-cache.service';
import { UpsertRateCommand } from '../../../../exchange/application/commands/upsert-rate/upsert-rate.command';
import { CryptoCatalogService } from '../../services/crypto-catalog.service';
import {
  CryptoCurrencyResponse,
  USD,
  toCryptoCurrencyResponse,
} from '../../services/crypto-currency.response';
import { CATALOG_UNAVAILABLE_MESSAGE } from '../../queries/search-crypto-catalog/search-crypto-catalog.handler';

@CommandHandler(AddCryptoCurrencyCommand)
export class AddCryptoCurrencyHandler implements ICommandHandler<AddCryptoCurrencyCommand> {
  private readonly logger = new Logger(AddCryptoCurrencyHandler.name);

  constructor(
    @Inject(CRYPTO_CURRENCY_REPOSITORY)
    private readonly repository: ICryptoCurrencyRepository,
    @Inject(CRYPTO_CATALOG_PROVIDER)
    private readonly provider: ICryptoCatalogProvider,
    @Inject(EXCHANGE_RATE_CACHE)
    private readonly rates: IExchangeRateCache,
    private readonly catalog: CryptoCatalogService,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ catalogId }: AddCryptoCurrencyCommand): Promise<CryptoCurrencyResponse> {
    const existing = await this.repository.findById(catalogId);
    if (existing) return toCryptoCurrencyResponse(existing, this.rates);

    const quote = await this.fetchQuote(catalogId);
    let currency: CryptoCurrency;
    if (quote) {
      currency = cryptoCurrencyFromQuote(quote);
      await this.commandBus.execute(
        new UpsertRateCommand(cryptoKeyFromCatalogId(catalogId), USD, quote.usdPrice),
      );
    } else {
      // Без курса монету всё равно можно выбрать, если она пришла из поиска: курс догонит синк.
      const seen = this.catalog.findSeenCoin(catalogId);
      if (!seen) {
        if (quote === null) throw new NotFoundException('Криптовалюта не найдена в каталоге');
        throw new ServiceUnavailableException(CATALOG_UNAVAILABLE_MESSAGE);
      }
      currency = cryptoCurrencyFromCoin(seen);
    }

    await this.repository.save(currency);
    return toCryptoCurrencyResponse(currency, this.rates);
  }

  /** `null` — каталог ответил, но монеты с курсом нет; `undefined` — каталог недоступен. */
  private async fetchQuote(catalogId: string): Promise<CryptoQuote | null | undefined> {
    try {
      const quotes = await this.provider.fetchQuotes([catalogId]);
      return quotes.find((q) => q.id === catalogId) ?? null;
    } catch (error) {
      if (!(error instanceof CryptoProviderUnavailableError)) throw error;
      this.logger.warn(`Crypto catalog unavailable while adding ${catalogId}: ${error.message}`);
      return undefined;
    }
  }
}
