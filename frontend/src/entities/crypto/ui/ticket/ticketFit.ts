/** Крупная сумма билета: кегль от 30 до 17 px. Мельче цифры уже не читаются как главное число. */
export const AMOUNT_FONT_MAX = 30;
export const AMOUNT_FONT_MIN = 17;

/**
 * Кегль, при котором текст шириной `widthAtMax` (замер на `max`) влезет в `available`. Ширина
 * растёт с кеглем линейно — трекинг в `em`, — поэтому хватает одного замера. Шаг — полпикселя.
 */
export function fitFontSize(
  widthAtMax: number,
  available: number,
  max = AMOUNT_FONT_MAX,
  min = AMOUNT_FONT_MIN,
): number {
  if (widthAtMax <= 0 || widthAtMax <= available) return max;
  if (available <= 0) return min;
  return Math.max(min, Math.floor(((max * available) / widthAtMax) * 2) / 2);
}

/**
 * Что показывает разрез, если всё не влезает: `full` — курс и полная плашка, `short` — курс и
 * короткая плашка, `single` — что-то одно (предупреждение важнее курса).
 */
export type SeamFit = 'full' | 'short' | 'single';

export function pickSeamFit(widths: {
  available: number;
  main: number;
  full: number;
  short: number;
  gap: number;
}): SeamFit {
  const { available, main, full, short, gap } = widths;
  if (main + gap + full <= available) return 'full';
  if (main + gap + short <= available) return 'short';
  return 'single';
}
