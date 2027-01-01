import { toValue, type MaybeRefOrGetter } from 'vue';
import { useIssueDebt, useRecordEntry, type RecordedEntry } from '@/entities/debt';
import { importRecordKey, type ImportedTransaction } from '@/entities/imported-transaction';
import { useSubmitTransaction } from '@/features/add-transaction/model/useSubmitTransaction';
import { useSplitRecorder } from '@/features/split-expense/model/useSplitRecorder';
import { useCloseAllDebts } from '@/features/pay-debt/model/useCloseAllDebts';
import type { CryptoRecordResult } from '@/features/add-crypto/model/useCryptoRecordSubmit';
import { getServerErrorMessage } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import { debtNetAmount } from './debtAssign';
import type { RepaymentGroup } from './debtRepayment';
import type { ImportDraft, ImportRecord } from './importDraft';
import type { ImportDraftStore } from './importDraftStore';

type ConfirmPayload = Pick<ImportRecord, 'transactionId' | 'accountId' | 'toAccountId'>;

export type RecordOutcome =
  | 'done'
  /** Уже записывается или записана — второе нажатие. */
  | 'busy'
  /** Операция не записана, причина в `draft.error` (или уже в тосте). */
  | 'failed'
  /** Операция записана, импорт не закрылся: повтор только закроет его. */
  | 'unconfirmed';

/**
 * Единственное место, где импорт превращается в операцию: и строка инбокса, и полный экран,
 * и «Записать все» идут через него. Каждый шаг отмечается в `draft.record`.
 */
export function useImportRecorder(options: {
  userId: MaybeRefOrGetter<string | null>;
  store: ImportDraftStore;
  confirmImported: (id: string, payload: ConfirmPayload) => Promise<unknown>;
  dismissImported: (id: string) => Promise<unknown>;
  /** Куда записать переплату при возврате долга. */
  excessCategoryId: (group: RepaymentGroup) => string;
}) {
  const { toast } = useToast();
  const { submitAndWait } = useSubmitTransaction();
  const { recordSplit } = useSplitRecorder();
  const { closeAllDebts } = useCloseAllDebts();
  const { issueDebt } = useIssueDebt();
  const { findRecorded } = useRecordEntry();

  /** Держит черновик занятым, пока идут шаги: второе нажатие и сбой посередине его не сломают. */
  async function run(
    draft: ImportDraft,
    steps: (userId: string) => Promise<RecordOutcome>,
  ): Promise<RecordOutcome> {
    const userId = toValue(options.userId);
    if (!userId || draft.status !== 'idle') return 'busy';
    draft.status = 'saving';
    draft.error = null;
    try {
      const outcome = await steps(userId);
      if (outcome === 'done') options.store.finish(draft);
      return outcome;
    } catch (e) {
      console.error('Failed to record import:', e);
      if (draft.record) return 'unconfirmed';
      draft.error = 'Не удалось записать операцию';
      return 'failed';
    } finally {
      if (draft.status === 'saving') draft.status = 'idle';
    }
  }

  function fail(draft: ImportDraft, reason: string | null): RecordOutcome {
    draft.error = reason;
    return 'failed';
  }

  async function confirm(draft: ImportDraft): Promise<RecordOutcome> {
    const { transactionId, accountId, toAccountId } = draft.record!;
    try {
      await options.confirmImported(draft.item.id, { transactionId, accountId, toAccountId });
      return 'done';
    } catch {
      return 'unconfirmed';
    }
  }

  /** Под ключом черновика могла лежать и прежняя запись: импорт закрывает именно она. */
  function logRecorded(draft: ImportDraft, { transaction }: RecordedEntry) {
    const { id, account_id, to_account_id } = transaction!;
    draft.record = {
      kind: 'transaction',
      transactionId: id,
      accountId: account_id,
      toAccountId: to_account_id ?? undefined,
    };
  }

  async function createDebt(draft: ImportDraft, userId: string): Promise<string | null> {
    const { formData, debtAssign, debtFee, debtDirection } = draft;
    try {
      const recorded = await issueDebt(
        userId,
        {
          debt_type: debtDirection!,
          person_name: debtAssign.personName,
          amount: debtNetAmount(formData.amount, debtFee, formData.currency),
          fee: debtFee,
          currency: formData.currency,
          account_id: formData.accountId,
          date: new Date(formData.date).toISOString(),
          description: formData.description || null,
          moves_money: true,
        },
        importRecordKey(draft.item.id),
      );
      logRecorded(draft, recorded);
      return null;
    } catch (e) {
      return getServerErrorMessage(e) ?? 'Не удалось создать долг';
    }
  }

  /** Возвращает причину отказа; `''` — о ней уже сказал тост. */
  async function createTransaction(
    draft: ImportDraft,
    userId: string,
    quiet: boolean,
  ): Promise<string | null> {
    const { formData, split } = draft;
    const key = importRecordKey(draft.item.id);
    try {
      const isSplit = formData.type === 'expense' && split.shares.length > 0;
      const recorded = isSplit
        ? await recordSplit(userId, formData, split.shares, { key, quiet })
        : await submitAndWait(userId, formData, { key, quiet });
      logRecorded(draft, recorded);
      return null;
    } catch (e) {
      if (!quiet) return '';
      return getServerErrorMessage(e) ?? 'Не удалось записать операцию';
    }
  }

  /** `quiet` — без тостов: итог показывает строка инбокса. */
  function record(draft: ImportDraft, { quiet = false } = {}): Promise<RecordOutcome> {
    return run(draft, async (userId) => {
      if (draft.record?.kind === 'repayment') return closeRepayment(draft);
      if (!draft.record) {
        const invalid = draft.validate();
        if (invalid) return fail(draft, invalid);
        const reason =
          draft.hasDebtAssign && draft.debtDirection
            ? await createDebt(draft, userId)
            : await createTransaction(draft, userId, quiet);
        if (reason !== null) return fail(draft, reason || null);
      }
      const outcome = await confirm(draft);
      if (outcome === 'unconfirmed' && !quiet) {
        toast({
          title: 'Транзакция создана',
          description: 'Но не удалось отметить импорт подтверждённым. Проверьте инбокс.',
          variant: 'warning',
        });
      }
      return outcome;
    });
  }

  async function closeRepayment(draft: ImportDraft): Promise<RecordOutcome> {
    const outcome = await confirm(draft);
    toast(
      outcome === 'done'
        ? { title: 'Платёж проведён', variant: 'success' }
        : {
            title: 'Платёж проведён',
            description: 'Но не удалось отметить импорт подтверждённым. Проверьте инбокс.',
            variant: 'warning',
          },
    );
    return outcome;
  }

  /** Проводит импорт как возврат долга одного человека. */
  function repay(draft: ImportDraft, group: RepaymentGroup): Promise<RecordOutcome> {
    return run(draft, async (userId) => {
      const earlier = draft.record ? null : await findRecorded(importRecordKey(draft.item.id));
      if (earlier) {
        logRecorded(draft, earlier);
        return confirm(draft);
      }
      if (!draft.record) {
        const { accountId } = draft.formData;
        if (!accountId) return fail(draft, 'Выберите счёт для транзакции');
        let transactionId: string | null = null;
        const ok = await closeAllDebts(group.debts, accountId, userId, {
          paymentAmount: draft.bankAmount,
          // Округлили вверх — разница отдельной записью «подарок»; вниз — мелкий хвост прощаем.
          excessCategoryId: group.difference > 0 ? options.excessCategoryId(group) : undefined,
          forgiveRemainder: group.isNearMatch && group.difference < 0,
          transactionDate: draft.item.occurred_at ?? undefined,
          onTransactionCreated: (id) => {
            transactionId = id;
          },
          skipSuccessToast: true,
          errorToastTitle: 'Не удалось провести платёж',
        });
        if (!ok || !transactionId) return 'failed';
        draft.record = { kind: 'repayment', transactionId, accountId };
      }
      return closeRepayment(draft);
    });
  }

  /** `confirmImported` для билета крипты: записанный перевод попадает в журнал до запроса. */
  function confirmPurchase(draft: ImportDraft) {
    return (id: ImportedTransaction['id'], payload: ConfirmPayload) => {
      draft.record = { kind: 'crypto', ...payload };
      return options.confirmImported(id, payload);
    };
  }

  /** Покупка крипты: `submit` ведёт билет полного экрана, повтор после сбоя — только закрытие. */
  async function recordPurchase(
    draft: ImportDraft,
    submit: () => Promise<CryptoRecordResult>,
  ): Promise<{ outcome: RecordOutcome; result: CryptoRecordResult | null }> {
    let result: CryptoRecordResult | null = null;
    const outcome = await run(draft, async () => {
      if (draft.record) return confirm(draft);
      if (!draft.formData.accountId) return fail(draft, 'Выберите счёт для транзакции');
      result = await submit();
      if (result.status === 'done') return 'done';
      return result.status === 'unlinked' ? 'unconfirmed' : 'failed';
    });
    return { outcome, result };
  }

  /** Отклонённая операция уходит из списка сразу после ответа, без галочки. */
  async function dismiss(draft: ImportDraft): Promise<boolean> {
    if (draft.status !== 'idle') return false;
    draft.status = 'saving';
    try {
      await options.dismissImported(draft.item.id);
      draft.status = 'done';
      options.store.remove(draft.item.id);
      return true;
    } catch (e) {
      console.error('Failed to dismiss import:', e);
      draft.status = 'idle';
      toast({
        title: 'Не удалось отклонить импорт',
        description: getServerErrorMessage(e) ?? 'Попробуйте ещё раз',
        variant: 'error',
      });
      return false;
    }
  }

  return { record, repay, recordPurchase, confirmPurchase, dismiss };
}
