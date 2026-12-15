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

/**
 * Превращает дату из календаря (YYYY-MM-DD) в метку времени для бэкенда.
 * Якорь — полдень UTC: полночь бэкенд прочитал бы как предыдущие сутки в зонах
 * западнее Гринвича. Пустая дата означает «сейчас».
 */
export function calendarDateToIso(date: string | null | undefined): string {
  return date ? `${date}T12:00:00.000Z` : new Date().toISOString();
}
