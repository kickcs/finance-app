import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import type { TransactionInsert } from '@/shared/api/database.types';
import { HttpError } from '@/shared/api/http';
import { recordOnce, type RecordKey } from '@/shared/api/recordOnce';
import { useToast, type ToastOptions } from '@/shared/lib/composables/useToast';
import {
  alreadyRecordedToast,
  isSameEntry,
  type RecordedEntry,
  type WantedEntry,
} from '../lib/recordedEntry';
import { debtsApi, recordedUnderSameId } from './debtsApi';

export interface RecordEntryResult extends RecordedEntry {
  /** `false` — под ключом лежит другая запись, пользователю о ней уже сказано. */
  isAsWanted: boolean;
}

/**
 * Запись денег под ключом — одна, даже если после потерянного ответа форму поправили или сменили
 * вид записи. Вместо второй записи вернётся первая, а пользователь узнает, что именно записано.
 */
export function useRecordEntry() {
  const { toast } = useToast();

  async function recordEntry(
    key: RecordKey,
    wanted: WantedEntry,
    send: (id: string) => Promise<RecordedEntry>,
    notify: (outcome: ToastOptions) => unknown = toast,
  ): Promise<RecordEntryResult> {
    const { recorded, isRepeat } = await recordOnce(key, async (id) => {
      try {
        return await send(id);
      } catch (e) {
        const other = recordedUnderSameId(e);
        if (!other) throw e;
        return other;
      }
    });
    const isAsWanted = !isRepeat || isSameEntry(recorded, wanted);
    if (!isAsWanted) notify(alreadyRecordedToast(recorded));
    return { ...recorded, isAsWanted };
  }

  /** Обычная операция: доход, расход без участников или перевод. */
  function recordOperation(
    key: RecordKey,
    operation: TransactionInsert,
    notify?: (outcome: ToastOptions) => unknown,
  ): Promise<RecordEntryResult> {
    return recordEntry(
      key,
      { transaction: operation, debts: [] },
      async (id) => ({
        transaction: await transactionsApi.create({ ...operation, id }),
        debts: [],
      }),
      notify,
    );
  }

  /**
   * Перед записью, которой ключ не передать (возврат долга, начальная позиция): дошла ли прошлая
   * попытка. Если дошла, пользователь об этом узнает, и писать больше нечего.
   */
  async function findRecorded(key: RecordKey): Promise<RecordEntryResult | null> {
    const id = key.value;
    if (!id) return null;
    const transaction = await transactionsApi.getById(id).catch((e: unknown) => {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    });
    if (!transaction) return null;
    const debts = (await debtsApi.getAll()).filter(
      (debt) => debt.id === id || debt.source_transaction_id === id,
    );
    key.value = null;
    toast(alreadyRecordedToast({ transaction, debts }));
    return { transaction, debts, isAsWanted: false };
  }

  return { recordEntry, recordOperation, findRecorded };
}
