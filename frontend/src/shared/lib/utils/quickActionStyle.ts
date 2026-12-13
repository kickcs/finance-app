// Hex-суффиксы прозрачности: тон плитки и плашки суммы у быстрого действия.
const FILL_ALPHA = '0A'; // 4%
const BADGE_ALPHA = '22'; // 13%

/** Фон «заполненной» плитки быстрого действия в тон его цвета. */
export function quickActionFillStyle(color: string): {
  '--qa-color': string;
  backgroundColor: string;
} {
  return { '--qa-color': color, backgroundColor: `${color}${FILL_ALPHA}` };
}

/** Плашка суммы у плитки и круглая кнопка на мобильной главной. */
export function quickActionBadgeStyle(color: string): { color: string; backgroundColor: string } {
  return { color, backgroundColor: `${color}${BADGE_ALPHA}` };
}
