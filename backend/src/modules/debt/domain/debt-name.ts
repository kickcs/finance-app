/** Так долги чека называет фронтенд: участник, добавленный позже, получает то же имя. */
const RECEIPT_PREFIX = 'Чек: ';

/** Имя, которое Долг получает сам: по направлению и человеку. */
export function defaultDebtName(debtType: 'given' | 'taken', personName: string): string {
  return debtType === 'given' ? `Долг от ${personName}` : `Долг для ${personName}`;
}

export function isReceiptName(name: string): boolean {
  return name.startsWith(RECEIPT_PREFIX);
}
