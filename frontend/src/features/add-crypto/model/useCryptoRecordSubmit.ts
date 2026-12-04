import { toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { AccountWithBalances } from '@/entities/account';
import { invalidateAccountRelated, invalidateTransactionRelated } from '@/shared/api/invalidation';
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

function placeKey(place: PlaceChoice, otherName = ''): string {
  return JSON.stringify([place, place.kind === 'other' ? otherName.trim().toLowerCase() : '']);
}

/**
 * Запись крипты на место: счёт места (найти или создать) → операция → закрыть уведомление.
 * Повтор после сбоя идёт с того шага, где оборвалось, — как в `ImportConfirmPage`: операция,
 * которая уже записана, второй раз не создаётся. Не прошла запись — новый счёт места убирается.
 */
export function useCryptoRecordSubmit(options: {
  userId: MaybeRefOrGetter<string | null>;
  confirmImported: ConfirmImported;
}) {
  const queryClient = useQueryClient();

  let placeAccount: (PlaceAccount & { key: string }) | null = null;
  let recorded: { transactionId: string; place: PlaceAccount } | null = null;

  function reset() {
    placeAccount = null;
    recorded = null;
  }

  async function invalidate(userId: string) {
    try {
      await Promise.all([
        invalidateTransactionRelated(queryClient, userId),
        invalidateAccountRelated(queryClient, userId),
      ]);
    } catch (e) {
      console.error('Failed to refresh after crypto record:', e);
    }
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
      await invalidate(userId);
    }

    if (request.link) {
      try {
        await options.confirmImported(request.link.importId, {
          transactionId: recorded.transactionId,
          accountId: request.link.accountId,
          toAccountId: request.link.toAccountId,
        });
      } catch (error) {
        return { status: 'unlinked', error };
      }
    }

    const done = recorded;
    reset();
    return { status: 'done', ...done };
  }

  return { submit, reset };
}
