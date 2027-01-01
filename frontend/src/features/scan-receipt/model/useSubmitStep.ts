import { ref, computed, type Ref, type ComputedRef } from 'vue';
import { useIssueDebt } from '@/entities/debt';
import type { Transaction } from '@/shared/api/database.types';
import { getServerErrorMessage } from '@/shared/api/http';
import type { RecordKey } from '@/shared/api/recordOnce';
import { useQueryClient } from '@tanstack/vue-query';
import { useToast } from '@/shared/ui';
import { useHaptics } from '@/shared/lib/haptics';
import { roundAmount } from '@/shared/lib/format/currency';
import {
  importRecordKey,
  importedTransactionsApi,
  importedTransactionQueryKeys,
} from '@/entities/imported-transaction';
import { splitEvenly } from '@/shared/lib/splitEvenly';
import { useSplitRecorder } from '@/features/split-expense/model/useSplitRecorder';
import { findMissingPayment } from './missingPayment';
import { otherPayers } from './personName';
import type { ReceiptDraft } from './useReceiptDraft';
import type {
  ReceiptItem,
  Participant,
  ParticipantSummary,
  ParticipantSummaryItem,
  ScanReceiptFormData,
} from './types';

/** До сервера не дошли — `fetch` бросает TypeError с английским текстом браузера. */
function failureReason(error: unknown): string {
  if (error instanceof TypeError) return 'нет связи';
  return getServerErrorMessage(error) ?? 'ошибка сервера';
}

export function useSubmitStep(
  userId: () => string | null,
  items: Ref<ReceiptItem[]>,
  participants: Ref<Participant[]>,
  storeName: Ref<string | null>,
  totalAmount: ComputedRef<number>,
  getItemWithChargesTotal: (item: ReceiptItem) => number,
  /** When scanning a receipt for a Telegram-imported op, its id to confirm on success. */
  importedId: () => string | null = () => null,
) {
  const { trigger } = useHaptics();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { issueDebt } = useIssueDebt();
  const { recordSplit } = useSplitRecorder();

  const formData = ref<ScanReceiptFormData>({
    accountId: null,
    categoryId: '',
    description: '',
    date: Date.now(),
    createDebts: true,
    currency: 'UZS',
    secondPart: null,
  });
  const isSubmitting = ref(false);
  const submitError = ref<string | null>(null);
  const isSuccess = ref(false);

  // Кто платил по чеку: null — «Я» (обычный путь с транзакцией).
  // Другой участник — транзакция не создаётся, создаётся мой долг ему.
  const payerId = ref<string | null>(null);

  /** После сбоя или перезагрузки повторяется та же запись: ключ хранит черновик чека или импорт. */
  const linkedImport = importedId();
  const recordKey: RecordKey = linkedImport ? importRecordKey(linkedImport) : ref(null);

  /** К какой операции импорта относится чек на экране: без импорта помним это из черновика. */
  let receiptImport = linkedImport;

  /** Другой чек — другая запись, если это не чек к той же операции импорта. */
  function startOver() {
    receiptImport = linkedImport;
    if (!linkedImport) recordKey.value = null;
  }

  const attemptDraft = () => ({ importedId: receiptImport, recordKey: recordKey.value });

  /** Черновик продолжает свою запись, если он не от другой операции импорта. */
  function resumeAttempt(draft: Pick<ReceiptDraft, 'importedId' | 'recordKey'>) {
    const draftImport = draft.importedId ?? null;
    const attempt = draft.recordKey ?? null;
    receiptImport = linkedImport ?? draftImport;
    if (!linkedImport) recordKey.value = attempt;
    else if (!draftImport || draftImport === linkedImport) recordKey.value ??= attempt;
  }
  /** Деньги записаны; до `isSuccess` остаётся закрыть импорт. */
  const isRecorded = ref(false);

  const participantSummaries = computed<ParticipantSummary[]>(() => {
    const summaries = participants.value.map((p) => {
      const assignedItems = items.value
        .filter((item) => item.assignedParticipantIds.includes(p.id))
        .map((item) => {
          const sharedWith = item.assignedParticipantIds.length;
          const lineTotal = getItemWithChargesTotal(item);
          const shares = splitEvenly(lineTotal, sharedWith, formData.value.currency);
          const share = shares[item.assignedParticipantIds.indexOf(p.id)];
          return {
            id: item.id,
            name: item.name,
            qty: item.qty,
            lineTotal,
            share,
            sharedWith,
          };
        });

      return {
        id: p.id,
        name: p.name,
        isMe: p.isMe,
        color: p.color,
        itemCount: assignedItems.length,
        total: roundAmount(
          assignedItems.reduce((sum, i) => sum + i.share, 0),
          formData.value.currency,
        ),
        items: assignedItems,
      } as ParticipantSummary;
    });

    // Redistribute paidBy amounts: add paid-for participant's total to their payer
    for (const summary of summaries) {
      const participant = participants.value.find((p) => p.id === summary.id);
      if (participant?.paidById) {
        const payer = summaries.find((s) => s.id === participant.paidById);
        if (payer) {
          payer.total = roundAmount(payer.total + summary.total, formData.value.currency);
          summary.paidById = participant.paidById;
          summary.paidByName = payer.name;
        }
      }
    }

    return summaries;
  });

  /** Позиции, которые никому не отметили: в суммы людей они не входят. */
  const unassignedItems = computed<ParticipantSummaryItem[]>(() =>
    items.value
      .filter((item) => item.assignedParticipantIds.length === 0)
      .map((item) => {
        const lineTotal = getItemWithChargesTotal(item);
        const { id, name, qty } = item;
        return { id, name, qty, lineTotal, share: lineTotal, sharedWith: 1 };
      }),
  );

  /** Плательщик-«не я»; `null` — платил я */
  const payer = computed<Participant | null>(
    () => otherPayers(participants.value).find((p) => p.id === payerId.value) ?? null,
  );

  function setPayer(id: string | null) {
    payerId.value = id;
    // Чужую оплату мы не записываем, делить её между своими счетами незачем
    if (id) formData.value.secondPart = null;
  }

  function setAccount(id: string) {
    const { secondPart } = formData.value;
    formData.value.accountId = id;
    // Один счёт не может быть и первым, и вторым
    if (secondPart?.accountId === id) secondPart.accountId = null;
  }

  /** Кто должен мне: за кого платит другой, тот сам ничего не должен. */
  const debtors = computed(() =>
    participantSummaries.value.filter((summary) => {
      if (summary.isMe || summary.total <= 0) return false;
      return !participants.value.find((p) => p.id === summary.id)?.paidById;
    }),
  );

  /** Моя доля (включая тех, за кого плачу я) — сумма долга при «Платил не я» */
  const myShareTotal = computed(() => {
    const mine = participantSummaries.value.find((s) => s.isMe);
    return mine?.total ?? 0;
  });

  const debtName = computed(() => `Чек: ${storeName.value || 'Без названия'}`);

  async function handleSubmit() {
    const uid_ = userId();
    if (!uid_ || !isFormValid.value) return;
    // Double-tap guard + no resubmission after success
    if (isSubmitting.value || isSuccess.value) return;

    isSubmitting.value = true;
    submitError.value = null;
    try {
      const { transaction, synced } = payer.value
        ? await recordMyDebt(uid_, payer.value.name)
        : await recordExpense(uid_);
      isRecorded.value = true;
      if (transaction) await confirmImport(transaction);
      await synced;
      isSuccess.value = true;
      trigger('success');
    } catch (error: unknown) {
      console.error('Receipt submit failed:', error);
      submitError.value = failureReason(error);
      trigger('error');
    } finally {
      isSubmitting.value = false;
    }
  }

  /** «Платил не я»: расхода нет, есть только мой долг плательщику. */
  function recordMyDebt(uid_: string, payerName: string) {
    return issueDebt(
      uid_,
      {
        debt_type: 'taken',
        person_name: payerName,
        name: debtName.value,
        amount: myShareTotal.value,
        currency: formData.value.currency,
        account_id: formData.value.accountId,
        date: new Date(formData.value.date).toISOString(),
        moves_money: false,
      },
      recordKey,
    );
  }

  function recordExpense(uid_: string) {
    const shares = formData.value.createDebts
      ? debtors.value.map(({ name, total }) => ({
          person_name: name,
          amount: total,
          name: debtName.value,
        }))
      : [];
    const expense = { ...formData.value, amount: totalAmount.value };
    return recordSplit(uid_, expense, shares, { key: recordKey, quiet: true });
  }

  /** Расход уже записан, поэтому сбой здесь чек не отменяет — только предупреждаем. */
  async function confirmImport(transaction: Transaction) {
    if (!linkedImport) return;
    try {
      await importedTransactionsApi.confirm(linkedImport, {
        transactionId: transaction.id,
        accountId: transaction.account_id,
      });
      queryClient.invalidateQueries({ queryKey: importedTransactionQueryKeys.all });
    } catch (e) {
      console.error('Failed to confirm linked import:', e);
      toast({
        title: 'Чек сохранён',
        description: 'Но импорт остался в списке на подтверждение — проверьте инбокс.',
        variant: 'warning',
      });
    }
  }

  /** Чего не хватает, чтобы записать чек; `null` — можно записывать. */
  const missingPayment = computed(() =>
    findMissingPayment({
      formData: formData.value,
      payer: payer.value,
      myShareTotal: myShareTotal.value,
      totalAmount: totalAmount.value,
    }),
  );
  const isFormValid = computed(() => missingPayment.value === null);

  return {
    formData,
    payerId,
    payer,
    setPayer,
    setAccount,
    myShareTotal,
    participantSummaries,
    unassignedItems,
    debtors,
    isSubmitting,
    submitError,
    isSuccess,
    isRecorded,
    recordKey,
    startOver,
    attemptDraft,
    resumeAttempt,
    missingPayment,
    isFormValid,
    handleSubmit,
  };
}
