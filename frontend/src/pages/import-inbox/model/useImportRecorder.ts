import { toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { useSubmitTransaction } from '@/features/add-transaction/model/useSubmitTransaction';
import { useCloseAllDebts } from '@/features/pay-debt/model/useCloseAllDebts';
import type { CryptoRecordResult } from '@/features/add-crypto/model/useCryptoRecordSubmit';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { getServerErrorMessage } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import { createCommissionTransaction, createDebtForImport } from './debtAssign';
import type { RepaymentGroup } from './debtRepayment';
import type { ImportDraft, ImportRecord } from './importDraft';
import type { ImportDraftStore } from './importDraftStore';

const SPLIT_ROLLED_BACK = 'Не удалось создать долги для раздельного счёта. Операция отменена.';
const SPLIT_KEPT =
  'Не удалось создать часть долгов. Транзакция сохранена — проверьте её в истории.';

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
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { submitAndWait, submitQuietly, rollbackTransaction } = useSubmitTransaction();
  const { closeAllDebts } = useCloseAllDebts();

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

  async function createDebt(
    draft: ImportDraft,
    userId: string,
    accountId: string,
  ): Promise<string | null> {
    const { formData, debtAssign, debtFee, debtDirection } = draft;
    try {
      const created = await createDebtForImport(userId, {
        direction: debtDirection!,
        personName: debtAssign.personName,
        totalAmount: formData.amount,
        fee: debtFee,
        accountId,
        currency: formData.currency,
        dateMs: formData.date,
        description: formData.description,
      });
      draft.record = { kind: 'transaction', transactionId: created.transactionId, accountId };
      return null;
    } catch {
      return 'Не удалось создать долг';
    }
  }

  /** Возвращает причину отказа; `''` — о ней уже сказал тост. */
  async function createTransaction(
    draft: ImportDraft,
    userId: string,
    accountId: string,
    quiet: boolean,
  ): Promise<string | null> {
    let created;
    try {
      created = quiet
        ? await submitQuietly(userId, draft.formData)
        : await submitAndWait(userId, draft.formData);
    } catch (e) {
      return getServerErrorMessage(e) ?? 'Не удалось записать операцию';
    }
    if (!created) return '';
    draft.record = {
      kind: 'transaction',
      transactionId: created.id,
      accountId,
      toAccountId:
        draft.formData.type === 'transfer' ? (draft.formData.toAccountId ?? undefined) : undefined,
      siblingId: created.payment_sibling?.id ?? null,
    };
    return null;
  }

  // Комиссия идёт отдельной операцией после долга; её сбой долг не отменяет — только предупреждаем.
  async function createCommission(draft: ImportDraft, userId: string) {
    const record = draft.record!;
    if (draft.debtFee <= 0 || record.commissionCreated) return;
    try {
      await createCommissionTransaction(userId, {
        accountId: record.accountId,
        amount: draft.debtFee,
        currency: draft.formData.currency,
        dateMs: draft.formData.date,
      });
      record.commissionCreated = true;
    } catch {
      toast({
        title: 'Долг создан',
        description: 'Не удалось записать комиссию — добавьте её вручную.',
        variant: 'warning',
      });
    }
  }

  async function createSplitDebts(draft: ImportDraft, userId: string): Promise<string | null> {
    const record = draft.record!;
    if (record.splitDebts === 'created') return null;
    // Отмечаем заранее: если запись оборвётся, повтор не создаст те же долги второй раз.
    record.splitDebts = 'partial';
    const created = await draft.split.createDebtsForSplit(
      record.transactionId,
      userId,
      record.accountId,
      draft.formData.currency,
      draft.formData.date,
    );
    if (created) {
      record.splitDebts = 'created';
      return null;
    }
    return (await rollbackSplit(draft, userId)) ? SPLIT_ROLLED_BACK : SPLIT_KEPT;
  }

  async function rollbackSplit(draft: ImportDraft, userId: string): Promise<boolean> {
    const { transactionId, siblingId } = draft.record!;
    const rolledBack = await rollbackTransaction(transactionId, userId, siblingId);
    if (rolledBack) draft.record = null;
    return rolledBack;
  }

  /** `quiet` — без тостов: итог показывает строка инбокса. */
  function record(draft: ImportDraft, { quiet = false } = {}): Promise<RecordOutcome> {
    return run(draft, async (userId) => {
      if (draft.record?.kind === 'repayment') return closeRepayment(draft);
      if (draft.record?.splitDebts === 'partial' && !(await rollbackSplit(draft, userId))) {
        return fail(draft, SPLIT_KEPT);
      }
      if (draft.record?.kind !== 'crypto') {
        const isDebt = draft.hasDebtAssign && !!draft.debtDirection;
        if (!draft.record) {
          const invalid = draft.validate();
          if (invalid) return fail(draft, invalid);
          const accountId = draft.formData.accountId!;
          const reason = isDebt
            ? await createDebt(draft, userId, accountId)
            : await createTransaction(draft, userId, accountId, quiet);
          if (reason !== null) return fail(draft, reason || null);
        }
        if (isDebt) {
          await createCommission(draft, userId);
          // После комиссии: иначе её списание со счёта не попадёт в кэш.
          invalidateDebtRelated(queryClient, userId).catch(console.error);
        } else if (draft.hasSplit) {
          const reason = await createSplitDebts(draft, userId);
          if (reason) return fail(draft, reason);
        }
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
