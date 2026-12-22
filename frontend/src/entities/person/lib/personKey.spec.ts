import { describe, it, expect } from 'vitest';
import { personKey } from './personKey';

describe('personKey', () => {
  it('нормализует регистр и пробелы', () => {
    expect(personKey('  АнЯ  ')).toBe('аня');
  });
});
