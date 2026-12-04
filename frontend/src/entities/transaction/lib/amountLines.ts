import type { Transaction } from '../model/types';
import { isExchange } from './exchange';

export interface AmountLinesOptions {
  /** Счёт, из карточки которого смотрим: перевод тогда рисуется односторонним */
  viewingAccountId?: string;
  /** Остаток по счёту после операции, если он вообще считается */
  balanceAfter?: number;
}

export interface AmountLines {
  /** Сумма в валюте счёта-получателя */
  conversion: boolean;
  /** Зачёркнутая исходная сумма расхода, часть которого вернули */
  originalAmount: boolean;
  /** Остаток по счёту после операции */
  balanceAfter: boolean;
  /** Пометка «часть из N» у операции, оплаченной с двух счетов */
  paymentPart: boolean;
  /** Сколько строк рисуется помимо самой суммы */
  count: number;
}

/**
 * Какие строки колонка суммы рисует помимо самой суммы.
 *
 * Единственный источник и для разметки `TransactionItem`, и для расчёта высоты
 * строки в виртуализированном списке: список резервирует слот заранее и
 * обрезает содержимое, если разошлись — поэтому условия должны жить в одном
 * месте, а не зеркалиться руками в двух файлах.
 */
export function getAmountLines(tx: Transaction, options: AmountLinesOptions = {}): AmountLines {
  // Обмен внутри счёта показывает обе стороны и со страницы самого счёта.
  const conversion =
    tx.type === 'transfer' &&
    (!options.viewingAccountId || isExchange(tx)) &&
    !!tx.to_currency &&
    tx.to_currency !== tx.currency;

  const originalAmount = !tx.is_informational && !!tx.has_debt_returns && tx.type === 'expense';

  const balanceAfter = options.balanceAfter !== undefined;

  const paymentPart = !!tx.payment_sibling;

  return {
    conversion,
    originalAmount,
    balanceAfter,
    paymentPart,
    count: Number(conversion) + Number(originalAmount) + Number(balanceAfter) + Number(paymentPart),
  };
}
