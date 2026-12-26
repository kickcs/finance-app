/**
 * Тип операции на экране подтверждения. «Покупка криптовалюты» — не тип транзакции, а режим
 * страницы: записывается она обычным переводом на счёт места.
 */
export type ReviewType = 'expense' | 'income' | 'transfer' | 'crypto';

/** Чем операция станет в истории: покупка криптовалюты там — перевод. */
export type OperationType = Exclude<ReviewType, 'crypto'>;

export const REVIEW_TYPE_LABELS: Record<ReviewType, string> = {
  expense: 'Расход',
  income: 'Доход',
  transfer: 'Перевод',
  crypto: 'Покупка криптовалюты',
};

export interface ReviewRowsVisibility {
  /** Строка «Счёт» (расход/доход; у перевода счета внутри TransferPanel). */
  account: boolean;
  /** Строка «Категория» (у перевода категория фиксированная; при пометке долгом категория тоже фиксированная). */
  category: boolean;
  /** Вместо HeroAmount и строк счёта/категории — TransferPanel целиком. */
  transferPanel: boolean;
  /** Чип «Разделить» — только для расхода и только если операция не помечена как долг. */
  split: boolean;
  /** Строка «Дата»: у покупки криптовалюты дата — момент списания из уведомления. */
  date: boolean;
  /** Билет «ушло → пришло» вместо хиро-суммы и формы. */
  cryptoTicket: boolean;
}

/**
 * Какие строки чеклиста показывать для данного типа операции.
 * @param debtAssigned Операция помечена как «долг на человека» — категория
 * тогда фиксированная (debt_given/debt_taken), а разделение расхода
 * недоступно (сумма целиком уходит в долг).
 */
export function reviewRows(type: ReviewType, debtAssigned = false): ReviewRowsVisibility {
  const crypto = type === 'crypto';
  const transfer = type === 'transfer';
  return {
    account: !transfer && !crypto,
    category: !transfer && !crypto && !debtAssigned,
    transferPanel: transfer,
    split: type === 'expense' && !debtAssigned,
    date: !crypto,
    cryptoTicket: crypto,
  };
}
