import { http, HttpResponse } from 'msw';

export const emptyPortfolioResponse = {
  currency: 'UZS',
  totalUsdValue: 0,
  totalValue: 0,
  unrealizedUsdProfit: 0,
  unrealizedProfitPercent: null,
  realizedUsdProfit: 0,
  isIncomplete: false,
  rateUpdatedAt: null,
  positions: [],
};

export const cryptoHandlers = [
  http.get('*/api/crypto/currencies', () => HttpResponse.json([])),
  http.get('*/api/crypto/catalog/search', () => HttpResponse.json([])),
  http.get('*/api/crypto/portfolio', () => HttpResponse.json(emptyPortfolioResponse)),
  http.get('*/api/crypto/portfolio/history', () => HttpResponse.json([])),
];
