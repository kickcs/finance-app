import { describe, expect, it } from 'vitest';
import { pendingQuestions, type TriageContext, type TriageInput } from './triage';

const input = (overrides: Partial<TriageInput> = {}): TriageInput => ({
  recorded: false,
  importType: 'expense',
  merchant: 'KORZINKA',
  isCashWithdrawal: false,
  suggestedCategoryId: 'groceries',
  type: 'expense',
  isCrypto: false,
  amount: 45_000,
  currency: 'UZS',
  categoryId: 'groceries',
  description: 'KORZINKA',
  hasDebtAssign: false,
  hasSplit: false,
  hasSecondPart: false,
  notRepayment: false,
  plainExpense: false,
  onlyMe: false,
  ...overrides,
});

const context = (overrides: Partial<TriageContext> = {}): TriageContext => ({
  accountFits: true,
  cashAccountFits: false,
  categoryExists: true,
  isCafe: false,
  matchesDebt: false,
  cafeThreshold: 100_000,
  baseCurrency: 'UZS',
  ...overrides,
});

const cafe = (overrides: Partial<TriageInput> = {}) =>
  input({ amount: 100_000, categoryId: 'cafe', suggestedCategoryId: 'cafe', ...overrides });

describe('pendingQuestions', () => {
  it('всё известно — вопросов нет', () => {
    expect(pendingQuestions(input(), context())).toEqual([]);
  });

  it('несколько причин: сумма и счёт раньше остальных, дальше по порядку', () => {
    expect(
      pendingQuestions(
        input({ amount: 0, merchant: 'ZOOMRAD P2P', categoryId: '' }),
        context({ accountFits: false, categoryExists: false, matchesDebt: true }),
      ),
    ).toEqual(['amount', 'account', 'debt', 'p2p', 'category']);
  });

  it('ответы закрывают свои вопросы', () => {
    const p2p = input({ merchant: 'ZOOMRAD P2P', notRepayment: true, plainExpense: true });
    expect(pendingQuestions(p2p, context({ matchesDebt: true }))).toEqual([]);
    expect(pendingQuestions(cafe({ onlyMe: true }), context({ isCafe: true }))).toEqual([]);
  });

  describe('кафе', () => {
    it('спрашивает ровно с порога', () => {
      expect(pendingQuestions(cafe(), context({ isCafe: true }))).toEqual(['cafe']);
      expect(pendingQuestions(cafe({ amount: 99_999 }), context({ isCafe: true }))).toEqual([]);
    });

    it.each([
      ['порог выключен', cafe(), context({ isCafe: true, cafeThreshold: null })],
      ['чужая валюта', cafe({ currency: 'USD' }), context({ isCafe: true })],
      [
        'категорию выбрали руками',
        cafe({ suggestedCategoryId: 'groceries' }),
        context({ isCafe: true }),
      ],
      ['счёт уже разделили', cafe({ hasSplit: true }), context({ isCafe: true })],
      ['оплатили с двух счетов', cafe({ hasSecondPart: true }), context({ isCafe: true })],
    ])('не спрашивает: %s', (_title, value, ctx) => {
      expect(pendingQuestions(value, ctx)).toEqual([]);
    });
  });

  it('пометка долгом снимает всё, кроме суммы и счёта', () => {
    const debt = input({ merchant: 'ZOOMRAD P2P', hasDebtAssign: true, categoryId: '' });
    expect(pendingQuestions(debt, context({ categoryExists: false }))).toEqual([]);
    expect(pendingQuestions(debt, context({ accountFits: false }))).toEqual(['account']);
  });

  it('недозаполненные перевод и крипта в «Готовы» не попадают', () => {
    expect(pendingQuestions(input({ type: 'transfer' }), context())).toEqual(['p2p']);
    expect(pendingQuestions(input({ isCrypto: true }), context())).toEqual(['p2p']);
  });

  it('снятие наличных готово, как только известен счёт для них', () => {
    const cash = input({ isCashWithdrawal: true, type: 'transfer', categoryId: 'transfer' });
    expect(pendingQuestions(cash, context({ cashAccountFits: true }))).toEqual([]);
    expect(pendingQuestions(cash, context())).toEqual(['cash']);
    expect(pendingQuestions(cash, context({ accountFits: false }))).toEqual(['account', 'cash']);
  });

  it('уже записанную операцию осталось только закрыть', () => {
    expect(pendingQuestions(input({ recorded: true, amount: 0 }), context())).toEqual([]);
  });
});
