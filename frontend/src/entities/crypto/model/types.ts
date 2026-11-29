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
