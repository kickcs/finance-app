import { describe, it, expect } from 'vitest';
import { elapsedShare, paceZone } from './spendingPace';

describe('elapsedShare', () => {
  it('13-й день 31-дневного периода — 13/31, сегодня считается прошедшим', () => {
    expect(elapsedShare(13, 31)).toBeCloseTo(0.4194, 4);
  });

  it('не выходит за границы периода', () => {
    expect(elapsedShare(32, 31)).toBe(1);
    expect(elapsedShare(-1, 31)).toBe(0);
  });

  it('пустой период считается прошедшим целиком', () => {
    expect(elapsedShare(0, 0)).toBe(1);
  });
});

describe('paceZone', () => {
  it.each([
    [400, 1000, 'success'],
    [800, 1000, 'success'],
    [900, 1000, 'warning'],
    [1000, 1000, 'warning'],
    [1001, 1000, 'danger'],
  ] as const)('%d при плане %d — %s', (actual, ideal, zone) => {
    expect(paceZone(actual, ideal)).toBe(zone);
  });

  it('без плана вердикт спокойный', () => {
    expect(paceZone(500, 0)).toBe('success');
  });
});
