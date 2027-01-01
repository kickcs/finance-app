import { describe, expect, it } from 'vitest';
import { sharesGap, undividableReason } from './shares';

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
