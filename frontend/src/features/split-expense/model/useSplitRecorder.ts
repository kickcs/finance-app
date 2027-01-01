import { useQueryClient } from '@tanstack/vue-query';
import { debtsApi, type SplitExpenseResult, type SplitShareInput } from '@/entities/debt';
import {
  insertOperation,
  paymentTotal,
  undoOperation,
  useOperationNotice,
} from '@/entities/transaction';
import {
  buildSecondPartPayload,
  type SecondPart,
} from '@/features/payment-group/model/paymentParts';
import type { Transaction } from '@/shared/api/database.types';
import { HttpError } from '@/shared/api/http';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { recordOnce, type RecordKey } from '@/shared/api/recordOnce';
import { useToast } from '@/shared/lib/composables/useToast';
import { operationDay } from '@/shared/lib/date';
import { roundAmount } from '@/shared/lib/format/currency';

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

export interface RecordedSplit extends SplitExpenseResult {
  /** Кэш догнал сервер. Ждать не обязательно: сам расход уже записан. */
  synced: Promise<void>;
}

interface Essence {
  accounts: [string | null, string | null];
  categoryId: string;
  amount: number;
  currency: string;
  description: string | null;
  date: number | string;
  shares: { person_name: string | null; amount: number }[];
}

/** Что из записанного заметит пользователь, если дошла прошлая попытка, а форму успели поправить. */
function essence({ amount, currency, description, date, shares, ...rest }: Essence): string {
  const money = (value: number) => roundAmount(value, currency);
  return JSON.stringify([
    rest.accounts,
    rest.categoryId,
    money(amount),
    currency,
    (description ?? '').trim(),
    operationDay(date),
    shares.map((s) => `${s.person_name?.trim()} ${money(s.amount)}`).sort(),
  ]);
}

function essenceOfRecorded({ transaction, debts }: SplitExpenseResult): string {
  return essence({
    accounts: [transaction.account_id, transaction.payment_sibling?.account_id ?? null],
    categoryId: transaction.category_id,
    amount: paymentTotal(transaction),
    currency: transaction.currency,
    description: transaction.description,
    date: transaction.date,
    shares: debts.map((d) => ({ person_name: d.person_name, amount: d.total_amount })),
  });
}

/**
 * Единственный вход записи расхода с участниками — для формы, импорта и чека. Расход и долги
 * пишутся вместе или не пишутся совсем, поэтому после ошибки отменять нечего — только повторить.
 */
export function useSplitRecorder() {
  const queryClient = useQueryClient();
  const notices = useOperationNotice();
  const { toast } = useToast();

  async function recordSplit(
    userId: string,
    expense: ExpenseToSplit,
    participants: SplitShareInput[],
    { key, quiet = false }: RecordSplitOptions,
  ): Promise<RecordedSplit> {
    const { accountId, categoryId, currency, description, date, secondPart } = expense;
    // Кто ничего не должен, тому и долг не нужен.
    const shares = participants.filter((p) => p.amount > 0);
    const notice = quiet ? undefined : notices.start(userId, { ...expense, type: 'expense' });

    try {
      const transaction = {
        account_id: accountId!,
        category_id: categoryId,
        ...buildSecondPartPayload(expense.amount, secondPart, currency),
        currency,
        date: new Date(date).toISOString(),
        description: description || null,
      };
      const send = (id: string, people: SplitShareInput[]) =>
        debtsApi.split({ transaction: { id, ...transaction }, participants: people });
      const { recorded, isRepeat } = await recordOnce(key, async (id) => {
        try {
          return await send(id, shares);
        } catch (e) {
          // Прошлая попытка дошла ещё без участников: забираем записанное ею.
          if (shares.length > 0 && e instanceof HttpError && e.status === 409) return send(id, []);
          throw e;
        }
      });
      const wanted = essence({
        ...expense,
        accounts: [accountId, secondPart?.accountId ?? null],
        shares,
      });
      if (isRepeat && essenceOfRecorded(recorded) !== wanted) {
        toast({
          title: 'Расход уже записан',
          description: 'Прошлая попытка дошла с прежними данными — поправьте их в «Истории»',
          variant: 'warning',
        });
      }
      insertOperation(queryClient, userId, recorded.transaction);
      notice?.saved(() => undo(userId, recorded));
      return {
        ...recorded,
        synced: invalidateDebtRelated(queryClient, userId).catch(console.error),
      };
    } catch (e) {
      notice?.failed(e);
      throw e;
    }
  }

  async function undo(
    userId: string,
    { transaction, debts }: { transaction: Transaction; debts: { id: string }[] },
  ): Promise<boolean> {
    try {
      // Пока долги открыты, сервер расход не удалит.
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
