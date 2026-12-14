import { describe, it, expect } from 'vitest';
import {
  applyKeypadKey,
  draftFromAmount,
  formatKeypadDraft,
  parseKeypadDraft,
  type KeypadKey,
} from './keypad';

/** Набор клавиш с пустого (или заданного) черновика. */
function type(keys: KeypadKey[], fractionDigits: number, from = ''): string {
  return keys.reduce((draft, key) => applyKeypadKey(draft, key, fractionDigits), from);
}

describe('applyKeypadKey', () => {
  describe('целая валюта', () => {
    it('цифры дописываются справа, «000» добавляет три нуля', () => {
      expect(type(['4', '6', '000', '0'], 0)).toBe('460000');
    });

    it('ведущие нули не набираются', () => {
      expect(type(['0', '000', '5'], 0)).toBe('5');
    });

    it('запятой нет', () => {
      expect(type(['1', '2', 'decimal', '5'], 0)).toBe('125');
    });

    it('⌫ стирает цифру, а последняя стёртая даёт пустой ноль', () => {
      expect(type(['backspace'], 0, '750000')).toBe('75000');
      expect(type(['backspace'], 0, '7')).toBe('');
    });

    it('дробь, заданная извне, отбрасывается на первом нажатии', () => {
      expect(type(['backspace'], 0, '4623456.7')).toBe('462345');
      expect(type(['5'], 0, '12.7')).toBe('125');
    });
  });

  describe('валюта с дробью', () => {
    it('запятая ставится один раз', () => {
      expect(type(['1', '2', 'decimal', '5', 'decimal', '0'], 2)).toBe('12.50');
    });

    it('черновик держит висящую запятую и ноль в дроби', () => {
      expect(type(['1', '2', 'decimal'], 2)).toBe('12.');
      expect(type(['1', '2', 'decimal', '0'], 2)).toBe('12.0');
    });

    it('запятая первой даёт «0,»', () => {
      expect(type(['decimal', '5'], 2)).toBe('0.5');
    });

    it('в дроби не больше знаков, чем у валюты', () => {
      expect(type(['1', 'decimal', '2', '3', '4'], 2)).toBe('1.23');
    });

    it('⌫ стирает и запятую', () => {
      expect(type(['backspace'], 2, '12.5')).toBe('12.');
      expect(type(['backspace', 'backspace'], 2, '12.5')).toBe('12');
      expect(type(['backspace', 'backspace'], 2, '0.5')).toBe('');
    });

    it('лишняя дробь суммы извне подрезается до знаков валюты', () => {
      expect(type(['backspace'], 2, '10.125')).toBe('10.1');
    });
  });

  it('больше 12 цифр не набирается, лишнее отбрасывается целиком', () => {
    const twelve = type(Array<KeypadKey>(13).fill('9'), 0);
    expect(twelve).toBe('999999999999');
    expect(type(['backspace', 'backspace', '000'], 0, twelve)).toBe('9999999999');
    expect(type(['5', '5'], 2, '9999999999.9')).toBe('9999999999.95');
  });

  it('долгое ⌫ очищает всё', () => {
    expect(type(['clear'], 2, '12.5')).toBe('');
  });
});

describe('черновик ↔ число', () => {
  it('разбирается в число', () => {
    expect(parseKeypadDraft('')).toBe(0);
    expect(parseKeypadDraft('12.')).toBe(12);
    expect(parseKeypadDraft('12.50')).toBe(12.5);
  });

  it('строится из суммы, ноль — пустой', () => {
    expect(draftFromAmount(0)).toBe('');
    expect(draftFromAmount(1_200_000)).toBe('1200000');
    expect(draftFromAmount(12.5)).toBe('12.5');
  });

  it('на экране — разряды и запятая', () => {
    expect(formatKeypadDraft('')).toBe('0');
    expect(formatKeypadDraft('1200000')).toBe('1 200 000');
    expect(formatKeypadDraft('1200.')).toBe('1 200,');
    expect(formatKeypadDraft('0.05')).toBe('0,05');
  });
});
