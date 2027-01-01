import { useQueryClient } from '@tanstack/vue-query';
import {
  debtsApi,
  recordedUnderSameId,
  useRecordEntry,
  type RecordedEntry,
  type RecordEntryResult,
  type SplitExpenseInput,
  type SplitShareInput,
} from '@/entities/debt';
import { insertOperation, undoOperation, useOperationNotice } from '@/entities/transaction';
import {
  buildSecondPartPayload,
  type SecondPart,
} from '@/features/payment-group/model/paymentParts';
import type { Transaction } from '@/shared/api/database.types';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { RecordKey } from '@/shared/api/recordOnce';
import { uuid } from '@/shared/lib/uuid';

/** Форма расхода, черновик импорта и чек подходят как есть. */
export interface ExpenseToSplit {
  accountId: string | null;
  categoryId: string;
  /** Итог расхода: при оплате с двух счетов — обе части вместе. */
  amount: number;
  currency: string;
  description: string;
  date: number;
  secondPart: SecondPart | null;
}

interface RecordSplitOptions {
  /** Ключ повтора живёт столько же, сколько форма или черновик. */
  key: RecordKey;
  /** Без плашки: об итоге рассказывает вызывающий. */
  quiet?: boolean;
}

export interface RecordSplitResult extends RecordEntryResult {
  /** Кэш догнал сервер. Ждать не обязательно: сам расход уже записан. */
  synced: Promise<void>;
}

/**
 * Единственный вход записи расхода с участниками — для формы, импорта и чека. Расход и долги
 * пишутся вместе или не пишутся совсем, поэтому после ошибки отменять нечего — только повторить.
 */
export function useSplitRecorder() {
  const queryClient = useQueryClient();
  const notices = useOperationNotice();
  const { recordEntry } = useRecordEntry();

  async function recordSplit(
    userId: string,
    expense: ExpenseToSplit,
    participants: SplitShareInput[],
    { key, quiet = false }: RecordSplitOptions,
  ): Promise<RecordSplitResult> {
    const { accountId, categoryId, currency, description, date, secondPart } = expense;
    // Кто ничего не должен, тому и долг не нужен.
    const shares = participants.filter((p) => p.amount > 0);
    const notice = quiet
      ? undefined
      : notices.start(userId, { ...expense, type: 'expense' }, { isRepeat: key.value !== null });
    const transaction = {
      account_id: accountId!,
      category_id: categoryId,
      ...buildSecondPartPayload(expense.amount, secondPart, currency),
      currency,
      date: new Date(date).toISOString(),
      description: description || null,
    };
    const wanted = {
      transaction: { ...transaction, type: 'expense' as const },
      debts: shares.map(({ person_name, amount }) => ({
        debt_type: 'given' as const,
        person_name,
        total_amount: amount,
        currency,
      })),
    };

    const sync = () => invalidateDebtRelated(queryClient, userId).catch(console.error);
    try {
      const entry = await recordEntry(
        key,
        wanted,
        (id) => send(id, transaction, shares),
        notice?.replace,
      );
      const { transaction: recorded, debts, isAsWanted } = entry;
      if (recorded && isAsWanted) {
        insertOperation(queryClient, userId, recorded);
        notice?.saved(() => undo(userId, { transaction: recorded, debts }));
      }
      return { ...entry, synced: sync() };
    } catch (e) {
      notice?.failed(e);
      // Ответ мог потеряться, а расход — записаться.
      void sync();
      throw e;
    }
  }

  async function send(
    id: string,
    transaction: Omit<SplitExpenseInput['transaction'], 'id'>,
    shares: SplitShareInput[],
  ): Promise<RecordedEntry> {
    try {
      return await debtsApi.split({ transaction: { id, ...transaction }, participants: shares });
    } catch (e) {
      const recorded = recordedUnderSameId(e);
      const isPlainExpense =
        recorded?.transaction?.type === 'expense' && recorded.debts.length === 0;
      if (!isPlainExpense || shares.length === 0) throw e;
      // Прошлая попытка записала расход ещё без участников: доводим его до того, что в форме.
      return debtsApi.editSplit(
        id,
        { add: shares.map((share) => ({ ...share, id: uuid() })) },
        {
          ...transaction,
          ...(!transaction.second_part &&
            recorded.transaction?.payment_sibling && { second_part: null }),
        },
      );
    }
  }

  async function undo(
    userId: string,
    { transaction, debts }: { transaction: Transaction; debts: { id: string }[] },
  ): Promise<boolean> {
    try {
      if (debts.length > 0) {
        await debtsApi.editSplit(transaction.id, { remove: debts.map((d) => d.id) });
      }
      await undoOperation(queryClient, userId, transaction);
      return true;
    } catch (e) {
      console.error('Failed to undo split expense:', e);
      notices.undoFailed();
      return false;
    } finally {
      await invalidateDebtRelated(queryClient, userId);
    }
  }

  return { recordSplit };
}
