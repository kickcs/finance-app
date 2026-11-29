import { API_URL, http } from '@/shared/api/http';
import type {
  CryptoCatalogCoin,
  CryptoCurrency,
  CryptoPortfolio,
  PortfolioPosition,
  PortfolioValuePoint,
} from '../model/types';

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

interface PortfolioPositionResponse extends CryptoCurrencyResponse {
  quantity: number;
  accounts: Array<{ accountId: string; accountName: string; quantity: number }>;
  averageUsdPrice: number | null;
  usdValue: number | null;
  usdCost: number | null;
  unrealizedUsdProfit: number | null;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number | null;
  share: number | null;
}

interface PortfolioResponse {
  currency: string;
  totalUsdValue: number;
  totalValue: number | null;
  unrealizedUsdProfit: number;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number;
  isIncomplete: boolean;
  rateUpdatedAt: string | null;
  positions: PortfolioPositionResponse[];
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

function transformPosition(position: PortfolioPositionResponse): PortfolioPosition {
  return {
    ...transformCurrency(position),
    quantity: position.quantity,
    accounts: position.accounts.map((a) => ({
      account_id: a.accountId,
      account_name: a.accountName,
      quantity: a.quantity,
    })),
    average_usd_price: position.averageUsdPrice,
    usd_value: position.usdValue,
    usd_cost: position.usdCost,
    unrealized_usd_profit: position.unrealizedUsdProfit,
    unrealized_profit_percent: position.unrealizedProfitPercent,
    realized_usd_profit: position.realizedUsdProfit,
    share: position.share,
  };
}

function transformPortfolio(portfolio: PortfolioResponse): CryptoPortfolio {
  return {
    currency: portfolio.currency,
    total_usd_value: portfolio.totalUsdValue,
    total_value: portfolio.totalValue,
    unrealized_usd_profit: portfolio.unrealizedUsdProfit,
    unrealized_profit_percent: portfolio.unrealizedProfitPercent,
    realized_usd_profit: portfolio.realizedUsdProfit,
    is_incomplete: portfolio.isIncomplete,
    rate_updated_at: portfolio.rateUpdatedAt,
    positions: portfolio.positions.map(transformPosition),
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

  async getPortfolio(): Promise<CryptoPortfolio> {
    const data = await http.get<PortfolioResponse>('/crypto/portfolio');
    return transformPortfolio(data);
  },

  async getPortfolioHistory(): Promise<PortfolioValuePoint[]> {
    const data = await http.get<{ date: string; usdValue: number }[]>('/crypto/portfolio/history');
    return data.map((point) => ({ date: point.date, usd_value: point.usdValue }));
  },

  async addCurrency(catalogId: string): Promise<CryptoCurrency> {
    const data = await http.post<CryptoCurrencyResponse>('/crypto/currencies', { id: catalogId });
    return transformCurrency(data);
  },
};
