import { useLocalStorage } from '@vueuse/core';
import { getServerErrorMessage, HttpError } from '@/shared/api/http';
import { FALLBACK_CATEGORY_COLOR, TRANSFER_COLOR } from '@/shared/config/colors';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import {
  useToast,
  type ToastBalance,
  type ToastHandle,
  type ToastMark,
  type ToastOptions,
} from '@/shared/lib/composables/useToast';
import { formatCurrency } from '@/shared/lib/format/currency';
import { getInitial } from '@/shared/lib/format/text';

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
      label: getInitial(name),
      color: isTransfer ? TRANSFER_COLOR : (category?.color ?? FALLBACK_CATEGORY_COLOR),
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

export interface OperationToast {
  saved: (undo: () => Promise<boolean>) => void;
  /** `retry` получает эту же плашку, чтобы повтор шёл в ней. */
  failed: (error: unknown, retry?: (shown: ToastHandle) => unknown) => void;
  /** Итог — не «записали» и не «не записали»: вместо плашки обычный тост. */
  replace: (outcome: ToastOptions) => void;
}

/** Плашка операции: «записываем», а в ней же — итог с отменой или провал с повтором. */
export function useOperationToast() {
  const { toast } = useToast();
  const isBalanceHidden = useLocalStorage(STORAGE_KEYS.BALANCE_HIDDEN, false);

  /** `shown` — плашка прошлой попытки, если это повтор. */
  function start(
    text: TransactionToastText,
    balance: ToastBalance | undefined,
    shown?: ToastHandle,
  ): OperationToast {
    const pending: ToastOptions = {
      variant: 'pending',
      title: text.amount,
      description: 'Записываем',
      mark: text.mark,
      // При повторе остаток не показываем: первая попытка могла дойти и уже его изменить.
      balance: isBalanceHidden.value || shown ? undefined : balance,
      series: true,
      action: undefined,
    };
    shown?.update(pending);
    const handle = shown ?? toast(pending);
    return {
      saved: (undo) =>
        handle.update({
          variant: 'success',
          description: text.details,
          action: { label: 'Отменить', doneTitle: 'Отменили', onClick: undo },
        }),
      failed: (error, retry) =>
        handle.update({
          variant: 'error',
          title: 'Не записали',
          description: `${text.amount}. ${failureReason(error)}`,
          action: retry && { label: 'Повторить', onClick: () => retry(handle) },
        }),
      replace: (outcome) => {
        handle.dismiss();
        toast(outcome);
      },
    };
  }

  function undoFailed() {
    toast({
      title: 'Не удалось отменить',
      description: 'Проверьте операцию в истории',
      variant: 'error',
    });
  }

  return { start, undoFailed };
}
