import { http, HttpResponse } from 'msw';

export const cryptoHandlers = [
  http.get('*/api/crypto/currencies', () => HttpResponse.json([])),
  http.get('*/api/crypto/catalog/search', () => HttpResponse.json([])),
];
