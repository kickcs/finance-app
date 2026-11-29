import { type CryptoCurrency } from '../crypto-currency';

export interface ICryptoCurrencyRepository {
  findAll(): Promise<CryptoCurrency[]>;
  findById(catalogId: string): Promise<CryptoCurrency | null>;
  save(currency: CryptoCurrency): Promise<void>;
}

export const CRYPTO_CURRENCY_REPOSITORY = Symbol('CRYPTO_CURRENCY_REPOSITORY');
