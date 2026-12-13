import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { formatBillingCountdown, pickDueSoon } from './utils';
import type { RecurringSubscription } from './types';

describe('formatBillingCountdown', () => {
  it.each([
    [0, 'сегодня'],
    [1, 'завтра'],
    [2, 'через 2 дня'],
    [5, 'через 5 дней'],
    [11, 'через 11 дней'],
    [21, 'через 21 день'],
    [22, 'через 22 дня'],
  ])('%i → «%s»', (days, label) => {
    expect(formatBillingCountdown(days)).toBe(label);
  });

  it('прошедшая дата — без подписи', () => {
    expect(formatBillingCountdown(-1)).toBe('');
  });
});

describe('pickDueSoon', () => {
  // Полдень по местному времени: дата не съезжает ни в одном часовом поясе
  const inDays = (n: number) => new Date(2026, 11, 13 + n, 12).toISOString();

  function sub(id: string, days: number, status: 'active' | 'paused' = 'active') {
    return { id, status, billing_date: inDays(days) } as RecurringSubscription;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 13, 10));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('берёт активные в окне, сегодня включительно, по дате', () => {
    const picked = pickDueSoon(
      [
        sub('late', 8),
        sub('week', 7),
        sub('paused', 1, 'paused'),
        sub('today', 0),
        sub('past', -1),
      ],
      7,
      3,
    );
    expect(picked.map((s) => s.id)).toEqual(['today', 'week']);
  });

  it('не больше лимита', () => {
    const picked = pickDueSoon([sub('a', 3), sub('b', 1), sub('c', 2), sub('d', 0)], 7, 3);
    expect(picked.map((s) => s.id)).toEqual(['d', 'b', 'c']);
  });
});
