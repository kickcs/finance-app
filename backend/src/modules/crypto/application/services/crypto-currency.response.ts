import { type CryptoCatalogCoin } from '../../domain/crypto-catalog.provider';
import { type CryptoCurrency } from '../../domain/crypto-currency';
import { cryptoKeyFromCatalogId } from '../../domain/crypto-key';
import { type IExchangeRateCache } from '../../../exchange/application/services/exchange-rate-cache.service';

export const USD = 'USD';

/** Путь иконки относительно `/api`: картинки каталога клиент получает только через бэкенд. */
function iconPath(catalogId: string): string {
  return `/crypto/icons/${encodeURIComponent(catalogId)}`;
}

export interface CryptoCatalogCoinResponse {
  id: string;
  code: string;
  symbol: string;
  name: string;
  iconUrl: string;
}

export interface CryptoCurrencyResponse extends CryptoCatalogCoinResponse {
  isStablecoin: boolean;
  usdRate: number | null;
  usdChange24h: number | null;
  rateUpdatedAt: Date | null;
}

export function toCatalogCoinResponse(coin: CryptoCatalogCoin): CryptoCatalogCoinResponse {
  return {
    id: coin.id,
    code: cryptoKeyFromCatalogId(coin.id),
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    iconUrl: iconPath(coin.id),
  };
}

export function toCryptoCurrencyResponse(
  currency: CryptoCurrency,
  rates: IExchangeRateCache,
): CryptoCurrencyResponse {
  const code = cryptoKeyFromCatalogId(currency.catalogId);
  const rate = rates.get(code, USD);
  return {
    ...toCatalogCoinResponse({ ...currency, id: currency.catalogId }),
    isStablecoin: currency.isStablecoin,
    usdRate: rate?.rate ?? null,
    usdChange24h: currency.usdChange24h,
    rateUpdatedAt: rate?.updatedAt ?? null,
  };
}
