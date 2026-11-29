import { API_URL, http } from '@/shared/api/http';
import type { CryptoCatalogCoin, CryptoCurrency } from '../model/types';

interface CatalogCoinResponse {
  id: string;
  code: string;
  symbol: string;
  name: string;
  iconUrl: string;
}

interface CryptoCurrencyResponse extends CatalogCoinResponse {
  isStablecoin: boolean;
  usdRate: number | null;
  usdChange24h: number | null;
  rateUpdatedAt: string | null;
}

/** Иконка приходит путём относительно API: картинки каталога идут только через бэкенд. */
function transformCoin(coin: CatalogCoinResponse): CryptoCatalogCoin {
  return {
    id: coin.id,
    code: coin.code,
    symbol: coin.symbol,
    name: coin.name,
    icon_url: `${API_URL}${coin.iconUrl}`,
  };
}

function transformCurrency(currency: CryptoCurrencyResponse): CryptoCurrency {
  return {
    ...transformCoin(currency),
    is_stablecoin: currency.isStablecoin,
    usd_rate: currency.usdRate,
    usd_change_24h: currency.usdChange24h,
    rate_updated_at: currency.rateUpdatedAt,
  };
}

export const cryptoApi = {
  async searchCatalog(query: string): Promise<CryptoCatalogCoin[]> {
    const data = await http.get<CatalogCoinResponse[]>('/crypto/catalog/search', {
      params: { q: query },
    });
    return data.map(transformCoin);
  },

  async getCurrencies(): Promise<CryptoCurrency[]> {
    const data = await http.get<CryptoCurrencyResponse[]>('/crypto/currencies');
    return data.map(transformCurrency);
  },

  async addCurrency(catalogId: string): Promise<CryptoCurrency> {
    const data = await http.post<CryptoCurrencyResponse>('/crypto/currencies', { id: catalogId });
    return transformCurrency(data);
  },
};
