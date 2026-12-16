import { describe, it, expect } from 'vitest';
import { lensPosition } from './useLensScrub';

describe('lensPosition', () => {
  it('идёт за пальцем вне слота «+»', () => {
    expect(lensPosition(0.4, 5, 2)).toBe(0.4);
    expect(lensPosition(3.6, 5, 2)).toBe(3.6);
  });

  it('не заходит за края панели', () => {
    expect(lensPosition(-1, 5, 2)).toBe(0);
    expect(lensPosition(7, 5, 2)).toBe(4);
  });

  it('перепрыгивает слот «+»: стоит на ближайшем соседе', () => {
    expect(lensPosition(1.4, 5, 2)).toBe(1);
    expect(lensPosition(1.99, 5, 2)).toBe(1);
    expect(lensPosition(2, 5, 2)).toBe(3);
    expect(lensPosition(2.7, 5, 2)).toBe(3);
  });

  it('у края «+» перепрыгивает на единственного соседа', () => {
    expect(lensPosition(3.5, 5, 4)).toBe(3);
    expect(lensPosition(0.5, 5, 0)).toBe(1);
  });

  it('без «+» просто ограничивает позицию', () => {
    expect(lensPosition(2.5, 4, -1)).toBe(2.5);
  });
});
