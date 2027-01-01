import { CalendarDate, type DateValue } from '@internationalized/date';
import { operationDay, operationMoment } from './index';

/** Convert ISO date string (YYYY-MM-DD) to CalendarDate. Returns undefined for null/empty. */
export function isoToCalendarDate(dateStr: string | null | undefined): DateValue | undefined {
  if (!dateStr) return undefined;
  const [year, month, day] = dateStr.split('-').map(Number);
  return new CalendarDate(year, month, day);
}

/** Convert a DateValue (from @internationalized/date) to ISO date string (YYYY-MM-DD). Returns null for undefined. */
export function dateValueToISO(date: DateValue | undefined): string | null {
  if (!date) return null;
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

/** День операции — для календаря. */
export function operationCalendarDay(moment: string | number | Date): DateValue | undefined {
  return isoToCalendarDate(operationDay(moment));
}

/** Момент операции после выбора дня в календаре; время суток — от прежнего момента. */
export function moveToCalendarDay(moment: number, day: DateValue): number {
  return Date.parse(operationMoment(dateValueToISO(day), moment));
}
