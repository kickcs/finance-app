/** Монета каталога. `code` — ключ валюты, под которым она лежит на счетах. */
export interface CryptoCatalogCoin {
  id: string;
  code: string;
  symbol: string;
  name: string;
  icon_url: string;
}

/** Криптовалюта из справочника с последним известным курсом к USD. */
export interface CryptoCurrency extends CryptoCatalogCoin {
  is_stablecoin: boolean;
  usd_rate: number | null;
  usd_change_24h: number | null;
  rate_updated_at: string | null;
}

export interface PortfolioAccountShare {
  account_id: string;
  account_name: string;
  quantity: number;
}

/** Позиция портфеля. У стейблкоина средней цены и прибыли нет; без курса нет и стоимости. */
export interface PortfolioPosition extends CryptoCurrency {
  quantity: number;
  accounts: PortfolioAccountShare[];
  average_usd_price: number | null;
  usd_value: number | null;
  usd_cost: number | null;
  unrealized_usd_profit: number | null;
  unrealized_profit_percent: number | null;
  realized_usd_profit: number | null;
  /** Доля в стоимости портфеля, 0..1. */
  share: number | null;
}

export interface CryptoPortfolio {
  /** Основная валюта пользователя. */
  currency: string;
  total_usd_value: number;
  /** `null` — нет курса USD к основной валюте. */
  total_value: number | null;
  /** Без стейблкоинов. */
  unrealized_usd_profit: number;
  unrealized_profit_percent: number | null;
  realized_usd_profit: number;
  /** Часть криптовалюты без курса в итог не вошла. */
  is_incomplete: boolean;
  rate_updated_at: string | null;
  positions: PortfolioPosition[];
}

/** Снимок стоимости портфеля за день, в USD. */
export interface PortfolioValuePoint {
  /** YYYY-MM-DD — календарный день пользователя. */
  date: string;
  usd_value: number;
}
