import { describe, expect, it } from 'vitest';
import { splitEvenly } from './splitEvenly';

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
