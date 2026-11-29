import { http, HttpResponse } from 'msw';

/** Ответ `GET /crypto/currencies` для одной валюты; `usdRate: null` — курса нет. */
export function cryptoCurrencyResponse(
  code: string,
  symbol: string,
  usdRate: number | null,
  rateUpdatedAt = '2026-11-29T09:05:00.000Z',
) {
  const id = code.slice('CG:'.length).toLowerCase();
  return {
    id,
    code,
    symbol,
    name: symbol,
    iconUrl: `/crypto/icons/${id}`,
    isStablecoin: false,
    usdRate,
    usdChange24h: null,
    rateUpdatedAt: usdRate === null ? null : rateUpdatedAt,
  };
}

export function balanceResponse(accountId: string, currency: string, balance: number) {
  return { id: `${accountId}-${currency}`, accountId, currency, balance, createdAt: '' };
}

/** Курсы фиата от сумов: 1 USD = 10 000 UZS. */
export const uzsRatesHandler = http.get('*/api/exchange-rates/batch', () =>
  HttpResponse.json({ baseCurrency: 'UZS', rates: { USD: { rate: 0.0001, updatedAt: '' } } }),
);
