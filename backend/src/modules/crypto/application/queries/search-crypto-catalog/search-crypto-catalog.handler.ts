import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { ServiceUnavailableException } from '@nestjs/common';
import { SearchCryptoCatalogQuery } from './search-crypto-catalog.query';
import { CryptoCatalogService } from '../../services/crypto-catalog.service';
import {
  CryptoCatalogCoinResponse,
  toCatalogCoinResponse,
} from '../../services/crypto-currency.response';
import { CryptoProviderUnavailableError } from '../../../domain/crypto-catalog.provider';

export const CATALOG_UNAVAILABLE_MESSAGE =
  'Каталог криптовалют сейчас недоступен, попробуйте позже';

@QueryHandler(SearchCryptoCatalogQuery)
export class SearchCryptoCatalogHandler implements IQueryHandler<SearchCryptoCatalogQuery> {
  constructor(private readonly catalog: CryptoCatalogService) {}

  async execute(query: SearchCryptoCatalogQuery): Promise<CryptoCatalogCoinResponse[]> {
    try {
      const coins = await this.catalog.search(query.query);
      return coins.map(toCatalogCoinResponse);
    } catch (error) {
      if (error instanceof CryptoProviderUnavailableError) {
        throw new ServiceUnavailableException(CATALOG_UNAVAILABLE_MESSAGE);
      }
      throw error;
    }
  }
}
