import { type CryptoCurrencyResponse } from '../../services/crypto-currency.response';

export interface PortfolioAccountShare {
  accountId: string;
  accountName: string;
  quantity: number;
}

/**
 * Позиция по одной криптовалюте. Поля справочника (`usdRate` — цена сейчас, `usdChange24h`,
 * `rateUpdatedAt`) те же, что в `GET /crypto/currencies`. У стейблкоина средней цены и прибыли нет.
 */
export interface PortfolioPositionResponse extends CryptoCurrencyResponse {
  quantity: number;
  /** Количество по счетам, включая скрытые. */
  accounts: PortfolioAccountShare[];
  averageUsdPrice: number | null;
  /** Стоимость по текущему курсу; `null` — курса нет. */
  usdValue: number | null;
  /** Сколько заплачено за текущее количество по средней цене. */
  usdCost: number | null;
  unrealizedUsdProfit: number | null;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number | null;
  /** Доля в стоимости портфеля, 0..1. */
  share: number | null;
}

export interface PortfolioResponse {
  /** Основная валюта пользователя. */
  currency: string;
  totalUsdValue: number;
  /** Итог в основной валюте; `null` — нет курса USD к ней. */
  totalValue: number | null;
  /** Без стейблкоинов и без позиций, которые нечем оценить. */
  unrealizedUsdProfit: number;
  unrealizedProfitPercent: number | null;
  realizedUsdProfit: number;
  /** Часть криптовалюты без курса в итог не вошла. */
  isIncomplete: boolean;
  /** Самый старый курс среди оценённых позиций. */
  rateUpdatedAt: Date | null;
  positions: PortfolioPositionResponse[];
}
