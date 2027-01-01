import { ref } from 'vue';
import { notifyManager, useMutation, useQueryClient } from '@tanstack/vue-query';
import {
  insertOperation,
  refreshAfterOperation,
  transferFee,
  undoOperation,
  useOperationNotice,
  type OperationToast,
} from '@/entities/transaction';
import { useRecordEntry, type RecordEntryResult } from '@/entities/debt/api/useRecordEntry';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { RecordKey } from '@/shared/api/recordOnce';
import type { ToastHandle } from '@/shared/ui';
import { useFeatureHints } from '@/features/feature-hints';
import { CATEGORY_IDS } from '@/entities/category';
import { buildSecondPartPayload } from '@/features/payment-group/model/paymentParts';
import type { TransactionFormData } from './useTransactionForm';
import type { Transaction } from '@/shared/api/database.types';

type NonDebtTransactionType = Exclude<TransactionFormData['type'], 'debt'>;

function assertNonDebt(
  formData: TransactionFormData,
): asserts formData is TransactionFormData & { type: NonDebtTransactionType } {
  if (formData.type === 'debt') {
    throw new Error('useSubmitTransaction does not handle debt type; use useDebtForm instead');
  }
}

interface SubmitPayload {
  userId: string;
  formData: TransactionFormData;
  key: RecordKey;
  /** Правка кэша и плашка: сделаны до запроса, чтобы экран мог сразу уйти. */
  prepared: Prepared;
  /** Экран уже ушёл — повторить можно только из плашки. */
  canRetry?: boolean;
}

interface Prepared {
  /** Убирает операцию, показанную до ответа сервера; при повторе её нет. */
  undoDraft?: () => void;
  notice?: OperationToast;
}

interface SubmitOptions {
  /** Ключ повтора живёт столько же, сколько форма или черновик. */
  key: RecordKey;
}

function buildApiPayload(userId: string, formData: TransactionFormData) {
  assertNonDebt(formData);
  const isTransfer = formData.type === 'transfer';
  const categoryId = isTransfer ? CATEGORY_IDS.TRANSFER : formData.categoryId;

  const fee = transferFee(formData);

  return {
    user_id: userId,
    account_id: formData.accountId!,
    category_id: categoryId,
    // formData.amount — итог операции; при второй части сюда уходит только первая.
    ...buildSecondPartPayload(
      formData.amount,
      isTransfer ? null : formData.secondPart,
      formData.currency,
    ),
    currency: formData.currency,
    type: formData.type,
    description: formData.description || null,
    date: new Date(formData.date).toISOString(),
    to_account_id: isTransfer ? formData.toAccountId : null,
    to_amount: isTransfer ? formData.toAmount : null,
    to_currency: isTransfer ? formData.toCurrency : null,
    fee_amount: fee > 0 ? fee : undefined,
  };
}

let draftCount = 0;

/** Операция, какой её вернёт сервер, — чтобы показать до ответа. */
function draftOperation(userId: string, formData: TransactionFormData): Transaction {
  const payload = buildApiPayload(userId, formData);
  const { second_part: secondPart, fee_amount: _fee, ...row } = payload;
  // Черновики переживают перезапуск в сохранённом кэше — одного счётчика мало.
  const id = `temp-${Date.now()}-${++draftCount}`;
  return {
    ...row,
    id,
    created_at: new Date().toISOString(),
    is_debt_related: false,
    is_informational: false,
    debt_id: null,
    returned_amount: 0,
    net_amount: row.amount,
    has_debt_returns: false,
    payment_group_id: secondPart ? `${id}-group` : null,
    settlement_id: null,
    usd_value: null,
    payment_sibling: secondPart ? { id: `${id}-second`, ...secondPart } : null,
  };
}

export function useSubmitTransaction() {
  const operationNotice = useOperationNotice();
  const queryClient = useQueryClient();
  const { recordOperation } = useRecordEntry();
  const { incrementCounter } = useFeatureHints();

  /**
   * До ответа сервера: операция в кэше и плашка. При повторе кэш не трогаем: первая попытка могла
   * дойти, и тогда перезапрос её уже принёс.
   */
  function prepare(
    userId: string,
    formData: TransactionFormData,
    isRepeat: boolean,
    { shown, quiet }: { shown?: ToastHandle; quiet?: boolean } = {},
  ): Prepared {
    assertNonDebt(formData);
    // Плашка показывает остаток «до и после», поэтому она раньше правки кэша.
    const notice = quiet ? undefined : operationNotice.start(userId, formData, { shown, isRepeat });
    const undoDraft = isRepeat
      ? undefined
      : insertOperation(
          queryClient,
          userId,
          draftOperation(userId, formData),
          transferFee(formData),
        );
    return { undoDraft, notice };
  }

  const mutation = useMutation({
    mutationFn: ({ userId, formData, key, prepared }: SubmitPayload) =>
      recordOperation(key, buildApiPayload(userId, formData), prepared.notice?.replace),

    onError: (error, { userId, formData, key, prepared, canRetry }) => {
      prepared.undoDraft?.();
      // Экран, который ждёт ответа, ещё открыт и хранит введённое: повтор — его кнопкой.
      const retry = (shown: ToastHandle) => submit(userId, formData, { key, shown });
      prepared.notice?.failed(error, canRetry ? retry : undefined);
    },

    onSuccess: ({ transaction, isAsWanted }, { userId, formData, prepared }) => {
      if (!transaction || !isAsWanted) {
        prepared.undoDraft?.();
        return;
      }
      if (formData.type === 'expense') {
        incrementCounter('expenses_count');
      }
      // Вместо черновика — записанная операция с настоящим id: её уже можно открыть.
      notifyManager.batch(() => {
        prepared.undoDraft?.();
        insertOperation(queryClient, userId, transaction, transferFee(formData));
      });
      prepared.notice?.saved(() => undo(transaction, userId));
    },

    onSettled: (result, _error, { userId }) => {
      // Под ключом нашлась другая запись — за ней могут стоять долги.
      const refresh = result?.isAsWanted === false ? invalidateDebtRelated : refreshAfterOperation;
      void refresh(queryClient, userId);
    },
  });

  /**
   * Fire-and-forget submit: applies optimistic updates SYNCHRONOUSLY,
   * then fires API call in background. Safe to navigate immediately after.
   * `shown` — плашка неудачной попытки, когда это её «Повторить»; с ней приходит и ключ.
   */
  function submit(
    userId: string,
    form: TransactionFormData,
    { key = ref(null), shown }: Partial<SubmitOptions> & { shown?: ToastHandle } = {},
  ) {
    // Копия: повторить могут, когда форма уже закрыта или заполняется заново.
    const formData = { ...form, secondPart: form.secondPart && { ...form.secondPart } };
    const prepared = prepare(userId, formData, key.value !== null, { shown });
    mutation.mutate({ userId, formData, key, prepared, canRetry: true });
  }

  /**
   * Ждёт ответа и отдаёт ошибку вызывающему; `quiet` — без плашки, об итоге расскажет он же.
   * Вернуться может и прежняя запись другого вида — см. `useRecordEntry`.
   */
  function submitAndWait(
    userId: string,
    formData: TransactionFormData,
    { key, quiet = false }: SubmitOptions & { quiet?: boolean },
  ): Promise<RecordEntryResult> {
    const prepared = prepare(userId, formData, key.value !== null, { quiet });
    return mutation.mutateAsync({ userId, formData, key, prepared });
  }

  async function undo(operation: Transaction, userId: string): Promise<boolean> {
    try {
      await undoOperation(queryClient, userId, operation);
      return true;
    } catch (e) {
      console.error('Failed to undo operation:', e);
      operationNotice.undoFailed();
      return false;
    } finally {
      void refreshAfterOperation(queryClient, userId);
    }
  }

  return {
    isSubmitting: mutation.isPending,
    error: mutation.error,
    submit,
    submitAndWait,
  };
}
