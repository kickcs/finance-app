import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { operationDay, operationMoment } from './index';

const ZONES = ['Asia/Tashkent', 'America/Los_Angeles', 'Pacific/Auckland', 'UTC'];

function inZone(zone: string, now: string) {
  vi.stubEnv('TZ', zone);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(ZONES)('день операции туда и обратно: %s', (zone) => {
  beforeEach(() => inZone(zone, '2026-12-28T09:00:00.000Z'));

  it('выбранный день читается тем же днём', () => {
    for (const day of ['2026-12-25', '2026-03-29', '2026-07-01', '2027-02-10']) {
      expect(operationDay(operationMoment(day))).toBe(day);
    }
  });

  it('правка даты сохраняет местное время исходной записи', () => {
    const original = new Date(2026, 11, 20, 0, 30, 15, 250);
    const moved = operationMoment('2026-12-25', original.toISOString());

    expect(new Date(moved)).toEqual(new Date(2026, 11, 25, 0, 30, 15, 250));
  });

  it('тот же день возвращает исходный момент без изменений', () => {
    const original = new Date(2026, 11, 20, 23, 59, 59, 999).toISOString();

    expect(operationMoment('2026-12-20', original)).toBe(original);
  });

  it('«сегодня» не уходит в будущее', () => {
    const today = operationDay(Date.now());
    const lateEvening = new Date(2026, 11, 20, 23, 59).toISOString();

    expect(operationMoment(today)).toBe(new Date().toISOString());
    expect(operationMoment(today, lateEvening)).toBe(new Date().toISOString());
  });
});

describe('чтение дня в Ташкенте', () => {
  beforeEach(() => inZone('Asia/Tashkent', '2026-12-28T09:00:00.000Z'));

  it.each([
    ['местная полночь', '2026-12-24T19:00:00.000Z'],
    ['полдень UTC', '2026-12-25T12:00:00.000Z'],
    ['точное время ночью', '2026-12-24T22:13:07.412Z'],
  ])('%s — 25 декабря', (_, moment) => {
    expect(operationDay(moment)).toBe('2026-12-25');
  });

  it('без даты момент — сейчас', () => {
    expect(operationMoment(null)).toBe('2026-12-28T09:00:00.000Z');
  });
});
