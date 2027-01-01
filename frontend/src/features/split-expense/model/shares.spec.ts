import { describe, expect, it } from 'vitest';
import { sharesGap, splitEvenly, undividableReason } from './shares';

describe('splitEvenly', () => {
  it('остаток достаётся последнему', () => {
    expect(splitEvenly(10000, 3, 'UZS')).toEqual([3333, 3333, 3334]);
  });

  it('в долларах не теряет центы', () => {
    expect(splitEvenly(8.7, 2, 'USD')).toEqual([4.35, 4.35]);
    expect(splitEvenly(10, 3, 'USD')).toEqual([3.33, 3.33, 3.34]);
  });

  it('никому — нечего делить', () => {
    expect(splitEvenly(10000, 0, 'UZS')).toEqual([]);
  });
});

describe('sharesGap', () => {
  it('превышение не прощается ни на копейку', () => {
    expect(sharesGap(100, [50, 51], 'UZS')).toBe(-1);
    expect(sharesGap(10, [5, 5.01], 'USD')).toBe(-0.01);
  });

  it('недобор от деления поровну руками не в счёт, больший — в счёт', () => {
    expect(sharesGap(10, [3.33, 3.33, 3.33], 'USD')).toBe(0);
    expect(sharesGap(10, [3.3, 3.3, 3.3], 'USD')).toBe(0.1);
  });

  it('не спотыкается о двоичные дроби', () => {
    expect(sharesGap(0.3, [0.1, 0.2], 'USD')).toBe(0);
  });
});

it('криптовалюту не делят', () => {
  expect(undividableReason('CG:BITCOIN')).toContain('криптовалюте');
  expect(undividableReason('UZS')).toBeNull();
});
