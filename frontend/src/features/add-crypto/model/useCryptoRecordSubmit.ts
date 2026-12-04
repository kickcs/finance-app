import { readonly, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { AccountWithBalances } from '@/entities/account';
import type { Toast } from '@/shared/lib/composables/useToast';
import { refreshAfterCryptoRecord } from './cryptoTransfer';
import { discardPlaceAccount, ensurePlaceAccount, type PlaceAccount } from './ensurePlaceAccount';
import type { PlaceChoice } from './places';

/** Уведомление из подтверждения, которое закрывается записанной операцией. */
export interface ImportLink {
  importId: string;
  accountId: string;
  toAccountId?: string;
}

export interface CryptoRecordRequest {
  place: PlaceChoice;
  otherName?: string;
  accounts: readonly AccountWithBalances[];
  /** Сама запись на счёт места: перевод или начальная позиция. Отдаёт id операции. */
  record: (placeAccountId: string) => Promise<{ id: string }>;
  link?: ImportLink | null;
}

export type CryptoRecordResult =
  | { status: 'done'; transactionId: string; place: PlaceAccount }
  /** Ничего не записано (или созданный счёт убран). */
  | { status: 'failed'; error: unknown }
  /** Операция записана, но уведомление не закрылось: повтор только закроет его. */
  | { status: 'unlinked'; error: unknown };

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
): Omit<Toast, 'id'> {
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
  return { title: 'Ошибка', description: texts.failed, variant: 'error' };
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
  let recorded: { transactionId: string; place: PlaceAccount } | null = null;
  /** Операция записана, уведомление нет: форма замораживается, повтор только закрывает его. */
  const isRecorded = ref(false);

  function reset() {
    placeAccount = null;
    recorded = null;
    isRecorded.value = false;
  }

  async function recordOnce(
    userId: string,
    request: CryptoRecordRequest,
  ): Promise<{ transactionId: string; place: PlaceAccount } | { error: unknown }> {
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
      const transaction = await request.record(place.accountId);
      return { transactionId: transaction.id, place };
    } catch (error) {
      // Не убрался — оставляем: повтор возьмёт этот же счёт и не наплодит дублей.
      if (await discardPlaceAccount(place)) placeAccount = null;
      return { error };
    }
  }

  async function submit(request: CryptoRecordRequest): Promise<CryptoRecordResult> {
    const userId = toValue(options.userId);
    if (!userId) return { status: 'failed', error: new Error('User not authenticated') };

    if (!recorded) {
      const result = await recordOnce(userId, request);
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
