import { describe, expect, it } from 'vitest';
import { HttpError } from '@/shared/api/http';
import { describeOcrError } from './ocrError';

const photo = new File(['x'.repeat(2048)], 'r.jpg', { type: 'image/jpeg' });

describe('describeOcrError', () => {
  it.each([
    [422, 'photo'],
    [413, 'photo'],
    [401, 'service'],
    [429, 'service'],
    [500, 'service'],
    [503, 'service'],
  ])('ответ %i — причина «%s»', (status, reason) => {
    expect(describeOcrError(new HttpError(status, ''), [photo]).reason).toBe(reason);
  });

  it('запрос не дошёл до сервера — нет связи', () => {
    expect(describeOcrError(new TypeError('Load failed'), [photo]).reason).toBe('offline');
  });

  it('в подробностях ответ сервера и параметры кадра', () => {
    const error = new HttpError(422, '', { message: 'Failed to process receipt image' });
    expect(describeOcrError(error, [photo]).details).toBe(
      'Failed to process receipt image [image/jpeg, 2KB]',
    );
  });
});
