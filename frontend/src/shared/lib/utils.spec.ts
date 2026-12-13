import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('размер шрифта из темы не путает с цветом текста', () => {
    expect(cn('text-body-sm', 'text-text-primary-light')).toBe(
      'text-body-sm text-text-primary-light',
    );
    expect(cn('text-caption font-semibold', 'text-primary')).toBe(
      'text-caption font-semibold text-primary',
    );
  });

  it('размер из темы заменяет стандартный размер, и наоборот', () => {
    expect(cn('text-sm', 'text-caption')).toBe('text-caption');
    expect(cn('text-body-sm', 'text-xs')).toBe('text-xs');
  });

  it('цвета по-прежнему вытесняют друг друга', () => {
    expect(cn('text-text-primary-light', 'text-primary')).toBe('text-primary');
  });

  it('последний из одинаковых отступов побеждает', () => {
    expect(cn('px-2 pb-1 pt-3', 'pt-0')).toBe('px-2 pb-1 pt-0');
  });

  it('leading перед размером шрифта не выбрасывает', () => {
    expect(cn('leading-none', 'text-h1')).toBe('leading-none text-h1');
    expect(cn('leading-snug', 'text-sm')).toBe('leading-snug text-sm');
    expect(cn('leading-none', 'leading-tight')).toBe('leading-tight');
  });
});
