// frontend/src/features/split-expense/model/useSplitTransactionEdit.ts
import { ref, computed, watch, type MaybeRefOrGetter, toValue } from 'vue';
import { debtsApi, type Debt, type SplitExpenseChanges } from '@/entities/debt';
import { roundAmount } from '@/shared/lib/format/currency';
import { uuid } from '@/shared/lib/uuid';
import { splitEvenly } from '@/shared/lib/splitEvenly';

export interface SplitParticipantView {
  debtId: string;
  personName: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  isClosed: boolean;
  hasPayments: boolean;
  isLocked: boolean;
  isNew: boolean;
}

interface PendingAdd {
  id: string;
  personName: string;
  amount: number;
}

interface PendingUpdate {
  amount?: number;
  personName?: string;
}

/**
 * Правка состава копится здесь и уходит вместе с правкой операции одним запросом — через `changes`.
 * `transactionIds` — строки операции: редактируемая и, при оплате с двух счетов, её пара.
 * `transactionAmount` — итог операции, а не сумма одной строки.
 */
export function useSplitTransactionEdit(
  transactionIds: MaybeRefOrGetter<string[]>,
  userId: MaybeRefOrGetter<string | null>,
  transactionAmount: MaybeRefOrGetter<number>,
  currency: MaybeRefOrGetter<string>,
) {
  const splitDebts = ref<Debt[]>([]);
  const isLoading = ref(false);

  // Track local changes
  const pendingAdds = ref<PendingAdd[]>([]);
  const pendingDeletes = ref<Set<string>>(new Set());
  const pendingUpdates = ref<Map<string, PendingUpdate>>(new Map());

  // Load split debts for transaction
  async function loadSplitDebts() {
    const txIds = toValue(transactionIds);
    const uid = toValue(userId);
    if (txIds.length === 0 || !uid) {
      splitDebts.value = [];
      return;
    }

    isLoading.value = true;
    try {
      const allDebts = await debtsApi.getAll();
      splitDebts.value = allDebts.filter(
        (d) => !!d.source_transaction_id && txIds.includes(d.source_transaction_id),
      );
    } catch {
      splitDebts.value = [];
    } finally {
      isLoading.value = false;
    }
  }

  // Ключ строкой: геттер отдаёт новый массив на каждый вызов.
  watch(() => toValue(transactionIds).join(), reload, { immediate: true });

  // Build participant views
  const participants = computed<SplitParticipantView[]>(() => {
    const existing = splitDebts.value
      .filter((d) => !pendingDeletes.value.has(d.id))
      .map((d) => {
        const update = pendingUpdates.value.get(d.id);
        const paidAmount = d.total_amount - d.remaining_amount;
        return {
          debtId: d.id,
          personName: update?.personName ?? d.person_name ?? '',
          amount: update?.amount ?? d.total_amount,
          paidAmount,
          remainingAmount: d.remaining_amount,
          isClosed: d.is_closed,
          hasPayments: paidAmount > 0,
          isLocked: paidAmount > 0 || d.is_closed,
          isNew: false,
        };
      });

    const added = pendingAdds.value.map((a) => ({
      debtId: a.id,
      personName: a.personName,
      amount: a.amount,
      paidAmount: 0,
      remainingAmount: a.amount,
      isClosed: false,
      hasPayments: false,
      isLocked: false,
      isNew: true,
    }));

    return [...existing, ...added];
  });

  const hasSplit = computed(() => participants.value.length > 0);

  const myShare = computed(() => {
    const participantTotal = participants.value.reduce((sum, p) => sum + p.amount, 0);
    return roundAmount(toValue(transactionAmount) - participantTotal, toValue(currency));
  });

  /** Почему такой состав не записать; `null` — можно. */
  const problem = computed(() => {
    if (participants.value.length === 0) return null;
    if (myShare.value < 0) return 'Доли участников больше расхода';
    const withoutShare = participants.value.find((p) => p.amount <= 0);
    return withoutShare ? `Укажите долю: ${withoutShare.personName}` : null;
  });

  /** Разница с записанным составом; `undefined` — состав не трогали. */
  const changes = computed<SplitExpenseChanges | undefined>(() => {
    const add = pendingAdds.value.map(({ id, personName, amount }) => ({
      id,
      person_name: personName,
      amount,
    }));
    const update = [...pendingUpdates.value].map(([debtId, { personName, amount }]) => ({
      debt_id: debtId,
      person_name: personName,
      amount,
    }));
    const remove = [...pendingDeletes.value];
    return add.length + update.length + remove.length > 0 ? { add, update, remove } : undefined;
  });

  function canEditParticipant(debtId: string): boolean {
    const p = participants.value.find((x) => x.debtId === debtId);
    return p ? !p.isLocked : false;
  }

  function updateParticipantAmount(debtId: string, amount: number) {
    if (!canEditParticipant(debtId)) return;

    const p = participants.value.find((x) => x.debtId === debtId);
    if (!p) return;

    if (p.isNew) {
      const idx = pendingAdds.value.findIndex((a) => a.id === debtId);
      if (idx > -1) pendingAdds.value[idx].amount = Math.max(0, amount);
    } else {
      const existing = pendingUpdates.value.get(debtId) ?? {};
      pendingUpdates.value.set(debtId, { ...existing, amount: Math.max(0, amount) });
    }
  }

  function updateParticipantName(debtId: string, name: string) {
    if (!canEditParticipant(debtId) || !name.trim()) return;

    const p = participants.value.find((x) => x.debtId === debtId);
    if (!p) return;

    if (p.isNew) {
      const idx = pendingAdds.value.findIndex((a) => a.id === debtId);
      if (idx > -1) pendingAdds.value[idx].personName = name.trim();
    } else {
      const existing = pendingUpdates.value.get(debtId) ?? {};
      pendingUpdates.value.set(debtId, { ...existing, personName: name.trim() });
    }
  }

  function addParticipant(name: string, amount: number) {
    if (!name.trim()) return;
    pendingAdds.value.push({
      // Он же id долга: повтор после потерянного ответа второй раз его не добавит.
      id: uuid(),
      personName: name.trim(),
      amount: Math.max(0, amount),
    });
  }

  function removeParticipant(debtId: string) {
    if (!canEditParticipant(debtId)) return;

    const p = participants.value.find((x) => x.debtId === debtId);
    if (!p) return;

    if (p.isNew) {
      const idx = pendingAdds.value.findIndex((a) => a.id === debtId);
      if (idx > -1) pendingAdds.value.splice(idx, 1);
    } else {
      pendingDeletes.value.add(debtId);
      pendingUpdates.value.delete(debtId);
    }
  }

  function handleTransactionAmountChange(newAmount: number, strategy: 'redistribute' | 'keep') {
    if (strategy === 'keep') {
      // Keep all participant amounts, myShare absorbs the difference
      return;
    }

    // Redistribute: only change unlocked participants
    const locked = participants.value.filter((p) => p.isLocked);
    const unlocked = participants.value.filter((p) => !p.isLocked);

    const lockedTotal = locked.reduce((sum, p) => sum + p.amount, 0);
    const availableForRedistribution = newAmount - lockedTotal;

    // Cannot redistribute: locked amounts already exceed new total
    if (availableForRedistribution <= 0) return;

    // Последняя часть — моя, с остатком от деления: она считается сама.
    const shares = splitEvenly(availableForRedistribution, unlocked.length + 1, toValue(currency));
    unlocked.forEach((p, i) => updateParticipantAmount(p.debtId, shares[i]));
  }

  function resetLocal() {
    pendingAdds.value = [];
    pendingDeletes.value = new Set();
    pendingUpdates.value = new Map();
  }

  function reload() {
    resetLocal();
    loadSplitDebts();
  }

  return {
    isLoading,
    hasSplit,
    participants,
    myShare,
    problem,
    changes,
    updateParticipantAmount,
    updateParticipantName,
    addParticipant,
    removeParticipant,
    handleTransactionAmountChange,
    reload,
  };
}
