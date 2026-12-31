import { TRANSFER_COLOR } from '@/shared/config/colors';
import { formatCurrency } from '@/shared/lib/format/currency';
import type { ToastBalance, ToastOptions } from '@/shared/lib/composables/useToast';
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
  mark: NonNullable<ToastOptions['mark']>;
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
