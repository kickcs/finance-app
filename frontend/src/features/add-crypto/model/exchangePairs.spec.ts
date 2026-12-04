import { describe, it, expect } from 'vitest';
import { availablePairs, rememberPair } from './exchangePairs';

describe('rememberPair', () => {
  it('свежая пара первой, дубль не повторяется, не больше четырёх', () => {
    let pairs = rememberPair([], { gave: 'USDT', got: 'BTC' });
    pairs = rememberPair(pairs, { gave: 'USDT', got: 'TON' });
    pairs = rememberPair(pairs, { gave: 'USDT', got: 'BTC' });
    expect(pairs).toEqual([
      { gave: 'USDT', got: 'BTC' },
      { gave: 'USDT', got: 'TON' },
    ]);
    for (const got of ['A', 'B', 'C', 'D']) pairs = rememberPair(pairs, { gave: 'USDT', got });
    expect(pairs).toHaveLength(4);
    expect(pairs[0].got).toBe('D');
  });
});

describe('availablePairs', () => {
  it('только пары, где отдаваемая валюта есть в месте', () => {
    const pairs = [
      { gave: 'USDT', got: 'BTC' },
      { gave: 'ETH', got: 'USDT' },
    ];
    expect(availablePairs(pairs, ['USDT'])).toEqual([{ gave: 'USDT', got: 'BTC' }]);
  });
});
