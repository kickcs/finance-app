import { describe, it, expect } from 'vitest';
import { CHILD_ROUTE_MAP } from './navigation';

describe('CHILD_ROUTE_MAP', () => {
  it('highlights History on subscription pages — their entry point lives there', () => {
    expect(CHILD_ROUTE_MAP['/subscriptions']).toBe('history');
  });
});
