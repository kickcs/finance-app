/** Классы, общие для списков, шторок и панели чека. */

export const INK = 'text-text-primary-light dark:text-text-primary-dark';
export const MUTED = 'text-text-secondary-light dark:text-text-secondary-dark';
export const ACCENT = 'text-primary dark:text-primary-hover';
export const WARNING = 'text-warning-text dark:text-warning-text-dark';
export const LINE = 'border-border-light dark:border-border-dark';
export const SURFACE = 'bg-surface-light dark:bg-surface-dark';

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
/** Съёмка тёмная в обеих темах. */
export const FOCUS_RING_ON_DARK =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

/** Нажатие отвечает сразу: кнопка чуть вдавливается. */
export const PRESS =
  'transition-[transform,background-color,color] duration-150 active:scale-[0.97] motion-reduce:transition-none';

export const LINK = `min-h-11 rounded-md font-semibold ${ACCENT} ${FOCUS_RING}`;

export const CHIP = `min-h-11 shrink-0 rounded-xl px-3.5 text-sm font-medium ${PRESS} ${FOCUS_RING}`;
export const CHIP_OFF = `${SURFACE} ${INK}`;
export const CHIP_ON = 'bg-primary text-white';

export const FIELD = `h-12 w-full min-w-0 rounded-xl px-3 text-base font-medium outline-none placeholder:font-normal placeholder:text-text-secondary-light focus-visible:ring-2 focus-visible:ring-primary dark:placeholder:text-text-secondary-dark ${SURFACE} ${INK}`;

/** Кнопка под содержимым строки: внутри неё нельзя держать другие кнопки. */
export const ROW_COVER = `absolute inset-0 rounded-lg ${FOCUS_RING}`;
