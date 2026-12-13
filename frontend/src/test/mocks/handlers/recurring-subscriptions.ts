import { http, HttpResponse } from 'msw';

/** Регулярная подписка в формате бэкенда (camelCase). */
export const mockRecurringSubscriptionResponse = {
  id: 'rs-1',
  userId: 'test-user-1',
  name: 'Интернет',
  description: null,
  amount: 150000,
  currency: 'UZS',
  accountId: 'acc-1',
  icon: 'wifi',
  color: '#38bdf8',
  frequency: 'monthly',
  frequencyDays: null,
  billingDate: '2025-06-15',
  notifyDaysBefore: [2],
  categoryId: 'cat-subscriptions',
  autoCharge: true,
  status: 'active',
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

export const recurringSubscriptionHandlers = [
  http.get('*/api/recurring-subscriptions/upcoming', () => HttpResponse.json([])),
  http.get('*/api/recurring-subscriptions', () => HttpResponse.json([])),
];
