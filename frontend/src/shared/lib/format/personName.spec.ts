import { describe, it, expect } from 'vitest';
import { isFeminineName, pastVerb, toDative } from './personName';

describe('toDative', () => {
  it.each([
    ['Ахмед', 'Ахмеду'],
    ['Алексей', 'Алексею'],
    ['Игорь', 'Игорю'],
    ['Мария', 'Марии'],
    ['Анна', 'Анне'],
    ['Катя', 'Кате'],
    ['Никита', 'Никите'],
  ])('%s → %s', (name, expected) => {
    expect(toDative(name)).toBe(expected);
  });

  it.each(['John', 'Ахмед ака', 'Ахмед Каримов', 'Тео', '•••'])(
    'непонятное имя остаётся как есть: %s',
    (name) => {
      expect(toDative(name)).toBe(name);
    },
  );
});

describe('isFeminineName / pastVerb', () => {
  it('женские имена на -а/-я', () => {
    expect(isFeminineName('Мария')).toBe(true);
    expect(pastVerb('Анна', 'вернул')).toBe('вернула');
  });

  it('мужские имена на -а/-я и всё неясное — мужской род', () => {
    expect(isFeminineName('Никита')).toBe(false);
    expect(isFeminineName('Илья')).toBe(false);
    expect(isFeminineName('Ахмед')).toBe(false);
    expect(isFeminineName('Anna')).toBe(false);
    expect(pastVerb('Ахмед', 'вернул')).toBe('вернул');
  });
});
