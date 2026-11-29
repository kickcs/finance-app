import { describe, it, expect } from 'vitest';
import { isOpenPosition } from './position';
import type { PortfolioPosition } from './types';

const position = (quantity: number) => ({ quantity }) as PortfolioPosition;

describe('isOpenPosition', () => {
  it('остаток в один сатоши — открытая позиция, как и на бэкенде', () => {
    expect(isOpenPosition(position(0.00000001))).toBe(true);
  });

  it('остаток меньше половины младшего разряда считается нулём', () => {
    expect(isOpenPosition(position(0.000000004))).toBe(false);
    expect(isOpenPosition(position(-0.000000004))).toBe(false);
  });
});
