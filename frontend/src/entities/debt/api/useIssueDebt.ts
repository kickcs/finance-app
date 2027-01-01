import { useQueryClient } from '@tanstack/vue-query';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { RecordKey } from '@/shared/api/recordOnce';
import { debtsApi, type IssueDebtInput } from './debtsApi';
import { useRecordEntry, type RecordEntryResult } from './useRecordEntry';

interface DebtToIssue extends Omit<IssueDebtInput, 'id' | 'transaction_id' | 'fee_amount'> {
  /** Ушли ли деньги со счёта: без этого Долг живёт без операции и комиссии. */
  moves_money: boolean;
  /** Комиссия сверх суммы; бывает только при выдаче. */
  fee?: number;
}

interface IssueDebtResult extends RecordEntryResult {
  /** Кэш догнал сервер. Ждать не обязательно: сам Долг уже записан. */
  synced: Promise<void>;
}

/** Единственный вход выдачи Долга — для формы, импорта и чужого чека. */
export function useIssueDebt() {
  const queryClient = useQueryClient();
  const { recordEntry } = useRecordEntry();

  async function issueDebt(
    userId: string,
    { moves_money, fee = 0, ...debt }: DebtToIssue,
    key: RecordKey,
  ): Promise<IssueDebtResult> {
    const input = {
      ...debt,
      person_name: debt.person_name.trim(),
      fee_amount: moves_money && debt.debt_type === 'given' ? fee : 0,
    };
    const { amount: total_amount, date: created_at, ...fields } = input;
    const wanted = {
      ...fields,
      total_amount,
      created_at,
      transaction_id: moves_money ? 'id' : null,
    };
    const sync = () => invalidateDebtRelated(queryClient, userId).catch(console.error);
    try {
      const entry = await recordEntry(key, { transaction: null, debts: [wanted] }, (id) =>
        // Один id на долг и операцию: по нему узнаётся запись любого вида.
        debtsApi.issue({ ...input, id, transaction_id: moves_money ? id : null }),
      );
      return { ...entry, synced: sync() };
    } catch (e) {
      // Ответ мог потеряться, а Долг — записаться.
      void sync();
      throw e;
    }
  }

  return { issueDebt };
}
