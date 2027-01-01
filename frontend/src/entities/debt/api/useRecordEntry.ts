import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import type { TransactionInsert } from '@/shared/api/database.types';
import { recordOnce, type RecordKey } from '@/shared/api/recordOnce';
import { useToast, type ToastOptions } from '@/shared/lib/composables/useToast';
import {
  alreadyRecordedToast,
  isSameEntry,
  type RecordedEntry,
  type WantedEntry,
} from '../lib/recordedEntry';
import { recordedUnderSameId } from './debtsApi';

export interface RecordEntryResult extends RecordedEntry {
  /** `false` — под ключом лежит другая запись, пользователю о ней уже сказано. */
  isAsWanted: boolean;
}

/** `earlier` — под ключом нашлась другая запись, и новой нет. */
export async function recordUnlessTaken<T>(
  key: RecordKey,
  send: (id: string) => Promise<T>,
  unseen?: string,
) {
  const { recorded, ...attempt } = await recordOnce(
    key,
    async (id) => {
      try {
        return { entry: await send(id), earlier: null };
      } catch (e) {
        const earlier = recordedUnderSameId(e);
        if (!earlier) throw e;
        return { entry: null, earlier };
      }
    },
    unseen,
  );
  // Подтвердить импорт записью без операции нельзя — иначе её ключ не отпустил бы его никогда.
  if (recorded.earlier && !recorded.earlier.transaction) key.value = null;
  return { ...recorded, ...attempt };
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
    const { unseen } = wanted;
    const { entry, earlier, isRepeat, attempt } = await recordUnlessTaken(key, send, unseen?.value);
    const recorded = entry ?? earlier;
    const looksAsWanted = !earlier && (!isRepeat || isSameEntry(recorded, wanted));
    const isUnseenInDoubt = looksAsWanted && !!unseen && attempt.unseen.length > 1;
    const isAsWanted = looksAsWanted && !isUnseenInDoubt;
    if (!isAsWanted) {
      notify(alreadyRecordedToast(recorded, isUnseenInDoubt ? unseen?.name : undefined));
    }
    return { ...recorded, isAsWanted };
  }

  /** Обычная операция: доход, расход без участников или перевод. */
  function recordOperation(
    key: RecordKey,
    operation: TransactionInsert,
    notify?: (outcome: ToastOptions) => unknown,
  ): Promise<RecordEntryResult> {
    const fee = { name: 'Комиссия', value: String(operation.fee_amount ?? 0) };
    return recordEntry(
      key,
      {
        transaction: operation,
        debts: [],
        unseen: operation.type === 'transfer' ? fee : undefined,
      },
      async (id) => ({
        transaction: await transactionsApi.create({ ...operation, id }),
        debts: [],
      }),
      notify,
    );
  }

  return { recordEntry, recordOperation };
}
