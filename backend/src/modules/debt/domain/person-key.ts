/** Долг хранит имя текстом, поэтому человек опознаётся по имени без регистра и крайних пробелов. */
export function personKey(name: string | null): string {
  return (name ?? '').trim().toLowerCase();
}
