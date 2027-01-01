import { readonly, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { AccountWithBalances } from '@/entities/account';
import type { RecordEntryResult } from '@/entities/debt';
import { wasRejected } from '@/shared/api/http';
import type { ToastOptions } from '@/shared/lib/composables/useToast';
import { refreshAfterCryptoRecord } from './cryptoTransfer';
import { discardPlaceAccount, ensurePlaceAccount, type PlaceAccount } from './ensurePlaceAccount';
import type { PlaceChoice } from './places';

/** Уведомление из подтверждения, которое закрывается записанной операцией. */
export interface ImportLink {
  importId: string;
  accountId: string;
  toAccountId?: string;
}

/** `isAsWanted` ложно, когда записанной оказалась прежняя попытка с другими данными. */
type RecordedOperation = Pick<RecordEntryResult, 'transaction' | 'isAsWanted'>;

export interface CryptoRecordRequest {
  place: PlaceChoice;
  otherName?: string;
  accounts: readonly AccountWithBalances[];
  /** Сама запись на счёт места: перевод или начальная позиция. */
  record: (placeAccountId: string) => Promise<RecordedOperation>;
  link?: ImportLink | null;
}

export type CryptoRecordResult =
  | { status: 'done'; transactionId: string; place: PlaceAccount; isAsWanted: boolean }
  /** Ничего не записано (или созданный счёт убран). */
  | { status: 'failed'; error: unknown }
  /** Операция записана, но уведомление не закрылось: повтор только закроет его. */
  | { status: 'unlinked'; error: unknown };

interface RecordedPurchase {
  transactionId: string;
  place: PlaceAccount;
  isAsWanted: boolean;
}

type ConfirmImported = (
  id: string,
  payload: { transactionId: string; accountId: string; toAccountId?: string },
) => Promise<unknown>;

/** Тексты тостов экрана: `retry` — подпись кнопки, которой повторить. */
export interface CryptoRecordTexts {
  done: string;
  recorded: string;
  retry: string;
  failed: string;
}

/** Тост по итогу записи; `linked` — уведомление закрылось вместе с ней. */
export function cryptoRecordToast(
  result: CryptoRecordResult,
  texts: CryptoRecordTexts,
  linked = false,
): ToastOptions {
  if (result.status === 'done') {
    const parts = [
      result.place.created && `Счёт «${result.place.name}» создан`,
      linked && 'уведомление закрыто',
    ].filter(Boolean);
    return {
      title: texts.done,
      description: parts.length ? parts.join(', ') : undefined,
      variant: 'success',
    };
  }
  if (result.status === 'unlinked') {
    return {
      title: texts.recorded,
      description: `Но уведомление не закрылось. Нажмите «${texts.retry}» ещё раз`,
      variant: 'warning',
    };
  }
  return { title: texts.failed, variant: 'error' };
}

function placeKey(place: PlaceChoice, otherName = ''): string {
  return JSON.stringify([place, place.kind === 'other' ? otherName.trim().toLowerCase() : '']);
}

/**
 * Счёт места → операция → закрыть уведомление; повтор идёт с оборвавшегося шага и операцию
 * не дублирует. Не прошла запись — новый счёт места убирается.
 */
export function useCryptoRecordSubmit(options: {
  userId: MaybeRefOrGetter<string | null>;
  confirmImported: ConfirmImported;
}) {
  const queryClient = useQueryClient();

  let placeAccount: (PlaceAccount & { key: string }) | null = null;
  let recorded: RecordedPurchase | null = null;
  /** Исход прошлой записи неизвестен: перевод мог лечь на новый счёт места. */
  let isUncertain = false;
  /** Операция записана, уведомление нет: форма замораживается, повтор только закрывает его. */
  const isRecorded = ref(false);

  function reset() {
    placeAccount = null;
    recorded = null;
    isUncertain = false;
    isRecorded.value = false;
  }

  async function recordAtPlace(
    userId: string,
    request: CryptoRecordRequest,
  ): Promise<RecordedPurchase | { error: unknown }> {
    const key = placeKey(request.place, request.otherName);
    // Счёт от прошлой попытки годится, только если место то же.
    if (placeAccount?.key !== key) placeAccount = null;
    try {
      placeAccount ??= {
        key,
        ...(await ensurePlaceAccount({
          userId,
          place: request.place,
          otherName: request.otherName,
          accounts: request.accounts,
        })),
      };
    } catch (error) {
      return { error };
    }

    const place = placeAccount;
    try {
      const { transaction, isAsWanted } = await request.record(place.accountId);
      const { id, account_id, to_account_id } = transaction!;
      // Прежняя попытка записала не сюда: новый счёт остался бы пустым.
      const isHere = account_id === place.accountId || to_account_id === place.accountId;
      const isLeft = !isHere && (await discardPlaceAccount(place));
      return {
        transactionId: id,
        place: isLeft ? { ...place, created: false } : place,
        isAsWanted,
      };
    } catch (error) {
      isUncertain ||= !wasRejected(error);
      // Вместе со счётом пропал бы и записанный перевод. Остался — повтор возьмёт этот же счёт.
      if (!isUncertain && (await discardPlaceAccount(place))) placeAccount = null;
      return { error };
    }
  }

  async function submit(request: CryptoRecordRequest): Promise<CryptoRecordResult> {
    const userId = toValue(options.userId);
    if (!userId) return { status: 'failed', error: new Error('User not authenticated') };

    if (!recorded) {
      const result = await recordAtPlace(userId, request);
      if ('error' in result) return { status: 'failed', error: result.error };
      recorded = result;
      await refreshAfterCryptoRecord(queryClient, userId);
    }

    if (request.link) {
      try {
        await options.confirmImported(request.link.importId, {
          transactionId: recorded.transactionId,
          accountId: request.link.accountId,
          toAccountId: request.link.toAccountId,
        });
      } catch (error) {
        isRecorded.value = true;
        return { status: 'unlinked', error };
      }
    }

    const done = recorded;
    reset();
    return { status: 'done', ...done };
  }

  return { submit, reset, isRecorded: readonly(isRecorded) };
}
