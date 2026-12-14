import { formatNumberWithSpaces, toPlainNumberString } from '@/shared/lib/format/currency';

export type KeypadDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type KeypadKey = KeypadDigit | '000' | 'decimal' | 'backspace' | 'clear';

/** Сотни миллиардов — с запасом для сумм в сумах, и строка суммы ещё влезает в шторку. */
const MAX_KEYPAD_DIGITS = 12;

/**
 * Черновик — набранная строка с точкой, как `rawValue` поля суммы: «12.» и «12.0» — ещё не
 * число, но на экране их надо показать как набрано. Ноль — пустая строка.
 */
export function draftFromAmount(amount: number): string {
  return amount > 0 ? toPlainNumberString(amount) : '';
}

export function parseKeypadDraft(draft: string): number {
  return parseFloat(draft) || 0;
}

/** Черновик для экрана: разряды пробелами, дробь через запятую, как на клавише. */
export function formatKeypadDraft(draft: string): string {
  const [integer, fraction] = draft.split('.');
  const grouped = formatNumberWithSpaces(integer) || '0';
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

/** Без ведущих нулей у целой части; «.5» → «0.5», а одинокий «0» — это пустой ноль. */
function normalize(draft: string): string {
  const [integer, fraction] = draft.split('.');
  const trimmed = integer.replace(/^0+/, '');
  return fraction === undefined ? trimmed : `${trimmed || '0'}.${fraction}`;
}

/** Сумма, заданная извне, может быть точнее валюты: первое нажатие отбрасывает лишнюю дробь. */
function fitFraction(draft: string, fractionDigits: number): string {
  const dot = draft.indexOf('.');
  if (dot < 0 || draft.length - dot - 1 <= fractionDigits) return draft;
  return fractionDigits === 0 ? draft.slice(0, dot) : draft.slice(0, dot + 1 + fractionDigits);
}

/** Черновик после нажатия клавиши; ввод сверх предела цифр или дроби отбрасывается целиком. */
export function applyKeypadKey(draft: string, key: KeypadKey, fractionDigits: number): string {
  const current = fitFraction(draft, fractionDigits);
  switch (key) {
    case 'clear':
      return '';
    case 'backspace':
      return normalize(current.slice(0, -1));
    case 'decimal':
      return fractionDigits === 0 || current.includes('.') ? current : `${current || '0'}.`;
  }
  const next = normalize(current + key);
  const [, fraction = ''] = next.split('.');
  const digits = next.replace('.', '').length;
  return digits > MAX_KEYPAD_DIGITS || fraction.length > fractionDigits ? current : next;
}
