import { type CryptoCatalogCoin, type CryptoQuote } from './crypto-catalog.provider';
import { isUsdStablecoin } from './stablecoins';

/** Запись справочника выбранных криптовалют. */
export interface CryptoCurrency {
  catalogId: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  isStablecoin: boolean;
  usdChange24h: number | null;
}

export function cryptoCurrencyFromCoin(coin: CryptoCatalogCoin): CryptoCurrency {
  return {
    catalogId: coin.id,
    symbol: coin.symbol,
    name: coin.name,
    imageUrl: coin.imageUrl,
    isStablecoin: isUsdStablecoin(coin.id),
    usdChange24h: null,
  };
}

export function cryptoCurrencyFromQuote(quote: CryptoQuote): CryptoCurrency {
  return { ...cryptoCurrencyFromCoin(quote), usdChange24h: quote.usdChange24h };
}
