import { describe, expect, it } from 'vitest';
import { quantityText } from './receiptText';

describe('quantityText', () => {
  it('цена в ней записана так же, как сумма строки рядом', () => {
    expect(quantityText({ qty: 3, unitPrice: 9.99 })).toBe('3 × 9.99');
    expect(quantityText({ qty: 0.5, unitPrice: 120000 })?.replace(/\s/g, ' ')).toBe(
      '0,5 × 120 000',
    );
  });

  it('у одной штуки пояснять нечего', () => {
    expect(quantityText({ qty: 1, unitPrice: 5000 })).toBeNull();
  });
});
