export * from './add-crypto-currency/add-crypto-currency.command';
export * from './add-crypto-currency/add-crypto-currency.handler';
export * from './sync-crypto-rates/sync-crypto-rates.command';
export * from './sync-crypto-rates/sync-crypto-rates.handler';
export * from './snapshot-portfolio-values/snapshot-portfolio-values.command';
export * from './snapshot-portfolio-values/snapshot-portfolio-values.handler';

import { AddCryptoCurrencyHandler } from './add-crypto-currency/add-crypto-currency.handler';
import { SyncCryptoRatesHandler } from './sync-crypto-rates/sync-crypto-rates.handler';
import { SnapshotPortfolioValuesHandler } from './snapshot-portfolio-values/snapshot-portfolio-values.handler';

export const CommandHandlers = [
  AddCryptoCurrencyHandler,
  SyncCryptoRatesHandler,
  SnapshotPortfolioValuesHandler,
];
