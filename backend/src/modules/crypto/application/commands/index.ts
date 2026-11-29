export * from './add-crypto-currency/add-crypto-currency.command';
export * from './add-crypto-currency/add-crypto-currency.handler';
export * from './sync-crypto-rates/sync-crypto-rates.command';
export * from './sync-crypto-rates/sync-crypto-rates.handler';

import { AddCryptoCurrencyHandler } from './add-crypto-currency/add-crypto-currency.handler';
import { SyncCryptoRatesHandler } from './sync-crypto-rates/sync-crypto-rates.handler';

export const CommandHandlers = [AddCryptoCurrencyHandler, SyncCryptoRatesHandler];
