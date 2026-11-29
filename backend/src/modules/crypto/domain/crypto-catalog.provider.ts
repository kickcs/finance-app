/** Монета каталога: id — идентичность (ADR 0004), тикер и название только для показа. */
export interface CryptoCatalogCoin {
  id: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
}

/** Курс монеты к USD и изменение за сутки в процентах. */
export interface CryptoQuote extends CryptoCatalogCoin {
  usdPrice: number;
  usdChange24h: number | null;
}

export interface CryptoImage {
  body: Buffer;
  contentType: string;
}

/** Источник каталога недоступен: вызывающий оставляет то, что знал раньше. */
export class CryptoProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoProviderUnavailableError';
  }
}

export interface ICryptoCatalogProvider {
  search(query: string): Promise<CryptoCatalogCoin[]>;
  /** Монеты без курса в ответ не попадают. */
  fetchQuotes(ids: string[]): Promise<CryptoQuote[]>;
  fetchImage(url: string): Promise<CryptoImage>;
}

export const CRYPTO_CATALOG_PROVIDER = Symbol('CRYPTO_CATALOG_PROVIDER');
