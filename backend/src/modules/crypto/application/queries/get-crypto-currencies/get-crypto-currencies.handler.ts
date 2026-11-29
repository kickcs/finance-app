import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetCryptoCurrenciesQuery } from './get-crypto-currencies.query';
import {
  CRYPTO_CURRENCY_REPOSITORY,
  ICryptoCurrencyRepository,
} from '../../../domain/repositories/crypto-currency.repository.interface';
import {
  EXCHANGE_RATE_CACHE,
  IExchangeRateCache,
} from '../../../../exchange/application/services/exchange-rate-cache.service';
import {
  CryptoCurrencyResponse,
  toCryptoCurrencyResponse,
} from '../../services/crypto-currency.response';

@QueryHandler(GetCryptoCurrenciesQuery)
export class GetCryptoCurrenciesHandler implements IQueryHandler<GetCryptoCurrenciesQuery> {
  constructor(
    @Inject(CRYPTO_CURRENCY_REPOSITORY)
    private readonly repository: ICryptoCurrencyRepository,
    @Inject(EXCHANGE_RATE_CACHE)
    private readonly rates: IExchangeRateCache,
  ) {}

  async execute(): Promise<CryptoCurrencyResponse[]> {
    const currencies = await this.repository.findAll();
    return currencies.map((currency) => toCryptoCurrencyResponse(currency, this.rates));
  }
}
