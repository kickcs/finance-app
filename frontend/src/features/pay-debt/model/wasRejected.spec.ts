import { describe, expect, it } from 'vitest';
import { HttpError } from '@/shared/api/http';
import { wasRejected } from './useSettleDebts';

describe('wasRejected', () => {
  it('4xx — отказ: ничего не записано, черновик можно вернуть', () => {
    expect(wasRejected(new HttpError(400, 'Bad Request'))).toBe(true);
    expect(wasRejected(new HttpError(409, 'Conflict'))).toBe(true);
  });

  it('5xx и обрыв сети — не отказ: запись могла пройти', () => {
    expect(wasRejected(new HttpError(500, 'Internal Server Error'))).toBe(false);
    expect(wasRejected(new HttpError(502, 'Bad Gateway'))).toBe(false);
    expect(wasRejected(new TypeError('Failed to fetch'))).toBe(false);
  });
});
