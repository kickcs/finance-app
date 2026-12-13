import { describe, it, expect } from 'vitest';
import { portfolioTotal } from './format';

describe('portfolioTotal', () => {
  it('итог в основной валюте, если сервер его посчитал', () => {
    expect(
      portfolioTotal({ currency: 'UZS', total_value: 31_488_000, total_usd_value: 2460 }),
    ).toEqual({
      amount: 31_488_000,
      currency: 'UZS',
    });
  });

  it('без курса USD к основной валюте — доллары', () => {
    expect(portfolioTotal({ currency: 'UZS', total_value: null, total_usd_value: 2460 })).toEqual({
      amount: 2460,
      currency: 'USD',
    });
  });

  it('основная валюта USD — доллары', () => {
    expect(portfolioTotal({ currency: 'USD', total_value: 2460, total_usd_value: 2460 })).toEqual({
      amount: 2460,
      currency: 'USD',
    });
  });
});
