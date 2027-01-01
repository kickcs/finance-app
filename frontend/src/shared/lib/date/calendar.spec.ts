import { describe, expect, it } from 'vitest';
import { CalendarDate } from '@internationalized/date';
import { moveToCalendarDay, operationCalendarDay } from './calendar';

describe('день операции в календаре', () => {
  const moment = new Date(2026, 11, 20, 0, 30).getTime();

  it('показывает местный день момента', () => {
    expect(operationCalendarDay(moment)).toEqual(new CalendarDate(2026, 12, 20));
  });

  it('выбранный день сохраняет время суток', () => {
    const moved = moveToCalendarDay(moment, new CalendarDate(2026, 12, 5));
    expect(moved).toBe(new Date(2026, 11, 5, 0, 30).getTime());
  });
});
