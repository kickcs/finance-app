import { defaultDebtName, isReceiptName } from './debt-name';

describe('имя Долга', () => {
  // Имя чека сочиняет фронтенд (`useSubmitStep.ts`): сменится текст там — менять и `RECEIPT_PREFIX`.
  it.each(['Чек: Korzinka', 'Чек: Без названия'])('«%s» — имя чека', (name) => {
    expect(isReceiptName(name)).toBe(true);
  });

  it.each([defaultDebtName('given', 'Чек'), defaultDebtName('taken', 'Чек: Иван'), 'Чек за ужин'])(
    '«%s» — не имя чека',
    (name) => {
      expect(isReceiptName(name)).toBe(false);
    },
  );
});
