import { describe, expect, it } from 'vitest';
import { AMOUNT_FONT_MAX, AMOUNT_FONT_MIN, fitFontSize, pickSeamFit } from './ticketFit';

describe('fitFontSize', () => {
  it('влезает на максимальном кегле — кегль не трогаем', () => {
    expect(fitFontSize(150, 200)).toBe(AMOUNT_FONT_MAX);
    expect(fitFontSize(200, 200)).toBe(AMOUNT_FONT_MAX);
  });

  it('не влезает — уменьшает пропорционально, шагом в полпикселя', () => {
    expect(fitFontSize(300, 200)).toBe(20);
    expect(fitFontSize(260, 200)).toBe(23);
  });

  it('мельче минимума не уменьшает', () => {
    expect(fitFontSize(1000, 200)).toBe(AMOUNT_FONT_MIN);
    expect(fitFontSize(300, 0)).toBe(AMOUNT_FONT_MIN);
  });

  it('без замера оставляет максимальный кегль', () => {
    expect(fitFontSize(0, 0)).toBe(AMOUNT_FONT_MAX);
  });
});

describe('pickSeamFit', () => {
  const widths = { main: 120, full: 100, short: 40, gap: 4 };

  it('всё влезает — курс и полная плашка', () => {
    expect(pickSeamFit({ ...widths, available: 224 })).toBe('full');
  });

  it('полная не влезает — короткая плашка', () => {
    expect(pickSeamFit({ ...widths, available: 223 })).toBe('short');
    expect(pickSeamFit({ ...widths, available: 164 })).toBe('short');
  });

  it('не влезает и короткая — остаётся одно', () => {
    expect(pickSeamFit({ ...widths, available: 163 })).toBe('single');
  });
});
