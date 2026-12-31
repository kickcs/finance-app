import { TRANSFER_COLOR } from '@/shared/config/colors';
import { formatCurrency } from '@/shared/lib/format/currency';
import { getServerErrorMessage, HttpError } from '@/shared/api/http';
import type { ToastBalance, ToastMark, ToastOptions } from '@/shared/lib/composables/useToast';
import { NO_CATEGORY_COLOR } from './display';

interface TransactionToastInput {
  type: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  category?: { name: string; color?: string };
  /** Название без категории: у перевода её нет, у остальных она могла не найтись. */
  fallbackName: string;
  accountName?: string;
}

export interface TransactionToastText {
  amount: string;
  /** Подпись записанной операции: «Такси, Humo». */
  details: string;
  mark: ToastMark;
}

/** Как операция выглядит в тосте: сумма, подпись и буква категории в кольце её цвета. */
export function transactionToastText(input: TransactionToastInput): TransactionToastText {
  const isTransfer = input.type === 'transfer';
  const category = isTransfer ? undefined : input.category;
  const name = category?.name ?? input.fallbackName;
  return {
    amount: formatCurrency(
      input.type === 'expense' ? -input.amount : input.amount,
      input.currency,
      { showSymbol: false, showSign: !isTransfer },
    ),
    details: [name, input.accountName].filter(Boolean).join(', '),
    mark: {
      label: name.charAt(0).toUpperCase(),
      color: isTransfer ? TRANSFER_COLOR : (category?.color ?? NO_CATEGORY_COLOR),
    },
  };
}

/** Остаток счёта до и после; без изменения показывать нечего. */
export function accountBalanceChange(
  account: string,
  before: number | undefined,
  after: number | undefined,
  currency: string,
): ToastBalance | undefined {
  if (before === undefined || after === undefined || before === after) return undefined;
  const format = (value: number) => formatCurrency(value, currency, { showSymbol: false });
  return { account, before: format(before), after: format(after) };
}

function failureReason(error: unknown): string {
  const fallback = error instanceof HttpError ? 'Ошибка сервера' : 'Нет связи';
  return getServerErrorMessage(error) ?? fallback;
}

/** Плашка операции: «записываем», а в ней же — итог с отменой или провал с повтором. */
export const operationToast = {
  pending: (text: TransactionToastText, balance?: ToastBalance): ToastOptions => ({
    variant: 'pending',
    title: text.amount,
    description: 'Записываем',
    mark: text.mark,
    balance,
    series: true,
    action: undefined,
  }),
  saved: (text: TransactionToastText, undo: () => Promise<boolean>): ToastOptions => ({
    variant: 'success',
    title: text.amount,
    description: text.details,
    action: { label: 'Отменить', doneTitle: 'Отменили', onClick: undo },
  }),
  failed: (text: TransactionToastText, error: unknown, retry?: () => unknown): ToastOptions => ({
    variant: 'error',
    title: 'Не записали',
    description: `${text.amount}. ${failureReason(error)}`,
    action: retry && { label: 'Повторить', onClick: retry },
  }),
};
