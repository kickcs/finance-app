/**
 * Date utility functions
 */

/**
 * Check if a date string represents today
 */
export function isToday(dateString: string): boolean {
  const date = new Date(dateString);
  const today = new Date();
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
}

/**
 * Check if a date string is in the past (before today)
 */
export function isPastDate(dateString: string): boolean {
  const date = new Date(dateString);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);
  return date < today;
}

/**
 * Format a Date to YYYY-MM-DD in local timezone.
 * Unlike toISOString().split('T')[0], this avoids UTC offset issues
 * (e.g. midnight UTC+5 becoming the previous day in UTC).
 */
export function toLocalISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Get today's date as ISO string (YYYY-MM-DD) in local timezone
 */
export function getTodayISO(): string {
  return toLocalISODate(new Date());
}

/** Местный день операции (YYYY-MM-DD) по её моменту. */
export function operationDay(moment: string | number | Date): string {
  return toLocalISODate(new Date(moment));
}

/**
 * Момент операции для выбранного дня. Время берётся у исходной записи, без неё — местный полдень:
 * он дальше всего от границ суток. «Сегодня» не уходит позже текущего момента.
 */
export function operationMoment(
  day: string | null | undefined,
  original?: string | number | Date | null,
): string {
  const now = new Date();
  if (!day) return now.toISOString();

  const base = original ? new Date(original) : null;
  if (base && operationDay(base) === day) return base.toISOString();

  const isToday = day === operationDay(now);
  if (!base && isToday) return now.toISOString();

  const [year, month, date] = day.split('-').map(Number);
  const moment = base ? new Date(base) : new Date(year, month - 1, date, 12);
  moment.setFullYear(year, month - 1, date);
  return (isToday && moment > now ? now : moment).toISOString();
}
