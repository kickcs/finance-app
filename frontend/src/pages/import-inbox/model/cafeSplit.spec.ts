import { describe, expect, it } from 'vitest';
import { cafeThresholdPresets, isCafeCategory, resolveCafeThreshold } from './cafeSplit';

const category = (id: string, name: string, icon = 'category') => ({ id, name, icon });

describe('isCafeCategory', () => {
  it.each([
    ['встроенная категория', category('cafe', 'Кафе и рестораны')],
    ['переименованная встроенная', category('cafe', 'Обеды')],
    ['своя категория с иконкой ресторана', category('8d0c', 'Еда вне дома', 'restaurant')],
    ['своя категория с названием', category('8d0c', 'Кафе')],
    ['латиница', category('8d0c', 'Coffee')],
    ['бар отдельным словом', category('8d0c', 'Бары')],
  ])('узнаёт: %s', (_title, value) => {
    expect(isCafeCategory(value)).toBe(true);
  });

  it.each([
    ['продукты', category('groceries', 'Продукты', 'shopping_basket')],
    ['кафель — это ремонт', category('8d0c', 'Кафель')],
    ['барбершоп — не бар', category('8d0c', 'Барбершоп')],
  ])('не путает: %s', (_title, value) => {
    expect(isCafeCategory(value)).toBe(false);
  });
});

describe('порог вопроса про кафе', () => {
  it('без настройки: 100 000 для сума, выключен для других валют', () => {
    expect(resolveCafeThreshold(undefined, 'UZS')).toBe(100_000);
    expect(resolveCafeThreshold(undefined, 'USD')).toBeNull();
  });

  it('настройка главнее: и своя сумма, и «Не спрашивать»', () => {
    expect(resolveCafeThreshold(70_000, 'UZS')).toBe(70_000);
    expect(resolveCafeThreshold(null, 'UZS')).toBeNull();
    expect(resolveCafeThreshold(15, 'USD')).toBe(15);
  });

  it('готовые суммы есть только у сума', () => {
    expect(cafeThresholdPresets('UZS')).toEqual([50_000, 100_000, 200_000, 500_000]);
    expect(cafeThresholdPresets('USD')).toEqual([]);
  });
});
