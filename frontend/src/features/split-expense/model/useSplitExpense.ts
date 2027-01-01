import { ref, computed, watch } from 'vue';
import type { SplitShareInput } from '@/entities/debt';
import { formatCurrency, roundAmount } from '@/shared/lib/format/currency';
import { sharesGap, splitEvenly, undividableReason } from './shares';
import type { SplitExpenseData, SplitMethod } from './types';
import { initialSplitData } from './types';

let participantIdCounter = 0;

function generateParticipantId(): string {
  return `participant_${++participantIdCounter}_${Date.now()}`;
}

export function useSplitExpense(totalAmountRef: () => number, currency: () => string) {
  const splitData = ref<SplitExpenseData>({
    ...initialSplitData,
    participants: [], // Create new array to avoid sharing reference
  });

  const totalToReturn = computed(() => {
    return splitData.value.participants.reduce((sum, p) => sum + p.amount, 0);
  });

  /** Участники с долгом — как их ждёт запись расхода; пусто, если не делим. */
  const shares = computed<SplitShareInput[]>(() =>
    splitData.value.enabled
      ? splitData.value.participants
          .filter((p) => p.amount > 0)
          .map((p) => ({ person_name: p.personName, amount: p.amount }))
      : [],
  );

  const validationError = computed(() => {
    const { enabled, participants, myShare } = splitData.value;
    // Открыли разделение и никого не выбрали — расход просто не делится.
    if (!enabled || participants.length === 0) return null;
    const undividable = undividableReason(currency());
    if (undividable) return undividable;

    const amounts = [myShare, ...participants.map((p) => p.amount)];
    const gap = sharesGap(totalAmountRef(), amounts, currency());
    if (gap === 0) return null;
    const amount = formatCurrency(Math.abs(gap), currency());
    return gap > 0 ? `Не распределено: ${amount}` : `Превышение на: ${amount}`;
  });

  const isValid = computed(() => validationError.value === null);

  function recalculateShares() {
    const total = totalAmountRef();
    const { participants, isIncluded, method } = splitData.value;
    if (total <= 0 || method !== 'equal') return;
    if (!isIncluded) splitData.value.myShare = 0;

    // Остаток от деления — мне, а если я не участвую — первому участнику.
    const parts = splitEvenly(total, participants.length + (isIncluded ? 1 : 0), currency());
    if (isIncluded) splitData.value.myShare = parts.pop()!;
    parts.reverse().forEach((share, i) => (participants[i].amount = share));
  }

  function addParticipant(name: string, fromContacts = false, personColor?: string) {
    if (!name.trim()) return;

    splitData.value.participants.push({
      id: generateParticipantId(),
      personName: name.trim(),
      amount: 0,
      fromContacts,
      personColor,
    });

    if (splitData.value.method === 'equal') {
      recalculateShares();
    }
  }

  function autoCalcMyShareInCustom() {
    if (splitData.value.method !== 'custom') return;

    if (!splitData.value.isIncluded) {
      splitData.value.myShare = 0;
      return;
    }

    const rest = roundAmount(totalAmountRef() - totalToReturn.value, currency());
    splitData.value.myShare = Math.max(0, rest);
  }

  function removeParticipant(id: string) {
    const index = splitData.value.participants.findIndex((p) => p.id === id);
    if (index > -1) {
      splitData.value.participants.splice(index, 1);

      if (splitData.value.method === 'equal') {
        recalculateShares();
      } else {
        autoCalcMyShareInCustom();
      }
    }
  }

  function updateParticipantAmount(id: string, amount: number) {
    const participant = splitData.value.participants.find((p) => p.id === id);
    if (participant) {
      participant.amount = Math.max(0, roundAmount(amount, currency()));
      if (splitData.value.method === 'custom') {
        autoCalcMyShareInCustom();
      }
    }
  }

  function setIsIncluded(included: boolean) {
    splitData.value.isIncluded = included;
    if (splitData.value.method === 'equal') {
      recalculateShares();
    } else {
      autoCalcMyShareInCustom();
    }
  }

  function updateParticipantName(id: string, name: string) {
    const participant = splitData.value.participants.find((p) => p.id === id);
    if (participant && name.trim()) {
      participant.personName = name;
    }
  }

  function setMethod(method: SplitMethod) {
    splitData.value.method = method;
    if (method === 'equal') {
      recalculateShares();
    }
  }

  function setMyShare(amount: number) {
    splitData.value.myShare = Math.max(0, roundAmount(amount, currency()));
  }

  function setEnabled(enabled: boolean) {
    splitData.value.enabled = enabled;
    if (enabled && splitData.value.participants.length === 0) {
      // Initialize with default values when enabled
      splitData.value.myShare = totalAmountRef();
    }
  }

  function reset() {
    splitData.value = {
      ...initialSplitData,
      participants: [], // Create new array to avoid sharing reference with initialSplitData
    };
  }

  // Watch for total amount changes and recalculate if in equal mode
  watch([totalAmountRef, currency], () => {
    if (splitData.value.enabled && splitData.value.method === 'equal') {
      recalculateShares();
    }
  });

  return {
    splitData,
    totalToReturn,
    shares,
    isValid,
    validationError,
    addParticipant,
    removeParticipant,
    updateParticipantAmount,
    updateParticipantName,
    setMethod,
    setMyShare,
    setIsIncluded,
    setEnabled,
    recalculateShares,
    reset,
  };
}
