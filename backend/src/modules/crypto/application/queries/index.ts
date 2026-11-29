export * from './search-crypto-catalog/search-crypto-catalog.query';
export * from './search-crypto-catalog/search-crypto-catalog.handler';
export * from './get-crypto-currencies/get-crypto-currencies.query';
export * from './get-crypto-currencies/get-crypto-currencies.handler';
export * from './get-crypto-icon/get-crypto-icon.query';
export * from './get-crypto-icon/get-crypto-icon.handler';
export * from './get-portfolio/get-portfolio.query';
export * from './get-portfolio/get-portfolio.handler';
export * from './get-portfolio/portfolio.response';

import { SearchCryptoCatalogHandler } from './search-crypto-catalog/search-crypto-catalog.handler';
import { GetCryptoCurrenciesHandler } from './get-crypto-currencies/get-crypto-currencies.handler';
import { GetCryptoIconHandler } from './get-crypto-icon/get-crypto-icon.handler';
import { GetPortfolioHandler } from './get-portfolio/get-portfolio.handler';

export const QueryHandlers = [
  SearchCryptoCatalogHandler,
  GetCryptoCurrenciesHandler,
  GetCryptoIconHandler,
  GetPortfolioHandler,
];
