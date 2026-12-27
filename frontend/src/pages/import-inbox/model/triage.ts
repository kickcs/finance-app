import type { ImportedTransactionType } from '@/entities/imported-transaction';
import { suggestsCryptoPurchase } from './cryptoPurchase';
import type { OperationType } from './reviewRows';

/** Вопросы инбокса в том порядке, в котором они задаются. */
export type QuestionKind = 'amount' | 'account' | 'cash' | 'debt' | 'p2p' | 'cafe' | 'category';

export interface TriageInput {
  /** Операция уже записана, осталось закрыть импорт. */
  recorded: boolean;
  importType: ImportedTransactionType;
  merchant: string | null;
  isCashWithdrawal: boolean;
  suggestedCategoryId: string | null;

  type: OperationType;
  isCrypto: boolean;
  amount: number;
  currency: string;
  categoryId: string;
  description: string;
  hasDebtAssign: boolean;
  hasSplit: boolean;
  hasSecondPart: boolean;

  notRepayment: boolean;
  plainExpense: boolean;
  onlyMe: boolean;
}

export interface TriageContext {
  /** На выбранном счёте есть баланс в валюте операции. */
  accountFits: boolean;
  /** Счёт наличных выбран и подходит для перевода. */
  cashAccountFits: boolean;
  categoryExists: boolean;
  isCafe: boolean;
  matchesDebt: boolean;
  cafeThreshold: number | null;
  baseCurrency: string;
}

/** О чём ещё спросить перед записью. Пустой список — операция готова. */
export function pendingQuestions(input: TriageInput, context: TriageContext): QuestionKind[] {
  if (input.recorded) return [];

  const questions: QuestionKind[] = [];
  if (input.amount <= 0) questions.push('amount');
  if (!context.accountFits) questions.push('account');
  if (input.isCashWithdrawal && input.type === 'transfer' && !input.isCrypto) {
    return context.cashAccountFits ? questions : [...questions, 'cash'];
  }
  // Перевод и крипту дозаполняют на полном экране: пока не записаны, вопрос остаётся открытым.
  const isUnfinished = input.isCrypto || input.type === 'transfer';
  if (isUnfinished && input.importType === 'expense') return [...questions, 'p2p'];
  if (isUnfinished || input.hasDebtAssign) return questions;

  // Разделил или оплатил с двух счетов — значит, про операцию уже всё решил сам.
  if (!input.hasSplit && !input.hasSecondPart) {
    if (context.matchesDebt && !input.notRepayment && input.type === input.importType) {
      questions.push('debt');
    }
    if (!input.plainExpense && looksLikeCrypto(input)) questions.push('p2p');
    if (!input.onlyMe && isCafeForCompany(input, context)) questions.push('cafe');
  }
  if (!context.categoryExists) questions.push('category');
  return questions;
}

function looksLikeCrypto(input: TriageInput): boolean {
  return suggestsCryptoPurchase({
    importType: input.importType,
    reviewType: input.type,
    merchant: input.merchant,
    description: input.description,
  });
}

/** Спрашиваем только о подсказанной категории: выбранную руками человек уже обдумал. */
function isCafeForCompany(input: TriageInput, context: TriageContext): boolean {
  return (
    input.type === 'expense' &&
    context.cafeThreshold !== null &&
    context.isCafe &&
    input.categoryId === input.suggestedCategoryId &&
    input.currency === context.baseCurrency &&
    input.amount >= context.cafeThreshold
  );
}
