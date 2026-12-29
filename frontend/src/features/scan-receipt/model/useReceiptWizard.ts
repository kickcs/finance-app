import { computed, ref, watch } from 'vue';
import { usePreferredReducedMotion, watchDebounced } from '@vueuse/core';
import { useHaptics } from '@/shared/lib/haptics';
import { DEVELOP_MS, usePhotoStep, type OcrResult } from './usePhotoStep';
import { isBlankItem, useItemsStep, type ExpectedOperation } from './useItemsStep';
import { useRemovedItems } from './useRemovedItems';
import { uid } from './uid';
import { useParticipantsStep } from './useParticipantsStep';
import { itemProblem } from './receiptText';
import { useLastParty } from './useLastParty';
import { useReceiptDraft } from './useReceiptDraft';
import { useSubmitStep } from './useSubmitStep';
import { STEP, type ReceiptStep } from './sheetModes';

/** Почему нельзя перейти вперёд. */
export type StepBlock = 'no-items' | 'invalid-item' | 'no-participants';

export type ReceiptWizard = ReturnType<typeof useReceiptWizard>;

export function useReceiptWizard(
  userId: () => string | null,
  /** Optional Telegram-imported op id to confirm once the receipt is submitted. */
  importedId: () => string | null = () => null,
  /** Сумма и валюта той же операции — из них считается «Сбор по операции». */
  expectedOp: () => ExpectedOperation | null = () => null,
) {
  const { trigger } = useHaptics();
  const reducedMotion = usePreferredReducedMotion();

  // Step state
  const currentStep = ref<ReceiptStep>(STEP.capture);

  // Step 2: Items (delegated to useItemsStep)
  const itemsStep = useItemsStep(expectedOp);
  const {
    items,
    currency,
    storeName,
    userCharges,
    gapDismissed,
    totalAmount,
    getItemWithChargesTotal,
    setOcrTotalAmount,
  } = itemsStep;

  const removedItems = useRemovedItems(itemsStep);

  /** Первая позиция без названия или без цены — с ней дальше нельзя. */
  const firstInvalidItem = computed(
    () => items.value.find((item) => itemProblem(item) !== null) ?? null,
  );

  // Step 3: Participants (delegated to useParticipantsStep)
  const participantsStep = useParticipantsStep(items);
  const { participants } = participantsStep;

  // «Как в прошлый раз» — состав участников последнего сохранённого чека
  const { lastParty, saveParty } = useLastParty();

  function restoreLastParty() {
    const party = lastParty.value;
    if (!party) return;
    participantsStep.restoreParty(party.members);
  }

  // Step 4: Submit (delegated to useSubmitStep)
  const submitStep = useSubmitStep(
    userId,
    items,
    participants,
    storeName,
    totalAmount,
    getItemWithChargesTotal,
    importedId,
  );
  const { formData } = submitStep;

  // Черновик: переживает случайное закрытие страницы (с шага 2 и дальше)
  const draftStore = useReceiptDraft();
  const { freshDraft } = draftStore;

  watchDebounced(
    [items, userCharges, gapDismissed, participants, formData, currentStep],
    () => {
      if (currentStep.value < STEP.items || submitStep.isSuccess.value) return;
      draftStore.save({
        step: currentStep.value,
        items: items.value,
        currency: currency.value,
        storeName: storeName.value,
        ocrTotalAmount: itemsStep.ocrTotalAmount.value,
        // Сбор по операции не сохраняем: он пересчитается из суммы операции,
        // а сохранённый сложился бы с пересчитанным и удвоил разницу.
        charges: userCharges.value,
        gapDismissed: gapDismissed.value,
        totalAmount: totalAmount.value,
        participants: participants.value,
        payerId: submitStep.payerId.value,
        formData: formData.value,
        manualMode: manualMode.value,
      });
    },
    { debounce: 500, deep: true },
  );

  function restoreDraft() {
    const draft = freshDraft.value;
    if (!draft) return;
    items.value = draft.items;
    currency.value = draft.currency;
    storeName.value = draft.storeName;
    itemsStep.setOcrTotalAmount(draft.ocrTotalAmount);
    userCharges.value = draft.charges;
    gapDismissed.value = draft.gapDismissed ?? false;
    participants.value = draft.participants;
    submitStep.payerId.value = draft.payerId;
    // Черновики, сохранённые до оплаты с двух счетов, этого поля не знают.
    formData.value = { ...draft.formData, secondPart: draft.formData.secondPart ?? null };
    manualMode.value = draft.manualMode;
    currentStep.value = Math.min(Math.max(draft.step, STEP.items), STEP.payment) as ReceiptStep;
    trigger('selection');
  }

  function discardDraft() {
    draftStore.clear();
  }

  // Успешный сабмит — запоминаем состав компании и очищаем черновик
  watch(submitStep.isSuccess, (success) => {
    if (success) {
      saveParty(participants.value);
      draftStore.clear();
    }
  });

  // Step navigation
  function goNext() {
    if (currentStep.value < STEP.payment) {
      currentStep.value = (currentStep.value + 1) as ReceiptStep;
      trigger('selection');
    }
  }

  function goBack() {
    if (currentStep.value > STEP.capture) {
      currentStep.value = (currentStep.value - 1) as ReceiptStep;
      trigger('selection');
    }
  }

  /** Назад — всегда, вперёд — с проверками. Возвращает причину отказа или `null`. */
  function goToStep(target: ReceiptStep): StepBlock | null {
    if (target === currentStep.value) return null;
    if (target > currentStep.value && target > STEP.items) {
      if (items.value.length === 0) return 'no-items';
      if (firstInvalidItem.value) return 'invalid-item';
    }
    const blocked = target === STEP.payment && participants.value.length === 0;
    const next = blocked ? STEP.people : target;
    if (next !== currentStep.value) {
      currentStep.value = next;
      trigger('selection');
    }
    return blocked ? 'no-participants' : null;
  }

  // Полосы удалённых строк живут до ухода из режима «Позиции»
  watch(currentStep, (step) => {
    if (step !== STEP.items) removedItems.clear();
  });

  // Step 1: Photo (delegated to usePhotoStep)
  function handleOcrResult(result: OcrResult) {
    manualMode.value = false;
    items.value = result.items.map((item) => ({
      id: uid(),
      name: item.name,
      qty: item.quantity,
      unitPrice: item.unitPrice,
      ocrTotalPrice: item.totalPrice ?? null,
      assignedParticipantIds: [],
    }));
    currency.value = result.currency;
    formData.value.currency = result.currency;
    storeName.value = result.storeName;
    setOcrTotalAmount(result.totalAmount);

    // Seed charges from OCR. Prefer flat amount when present (preserves exact value);
    // fall back to percent when only that is given.
    if (result.serviceChargeAmount && result.serviceChargeAmount > 0) {
      userCharges.value = [
        {
          id: uid(),
          label: 'Обслуживание',
          type: 'amount',
          amount: result.serviceChargeAmount,
          enabled: true,
        },
      ];
    } else if (result.serviceChargePercent && result.serviceChargePercent >= 0.1) {
      userCharges.value = [
        {
          id: uid(),
          label: 'Обслуживание',
          type: 'percent',
          percent: result.serviceChargePercent,
          enabled: true,
        },
      ];
    } else {
      userCharges.value = [];
    }

    // Use hashtags from OCR for description, fallback to store name
    if (result.hashtags?.length > 0) {
      formData.value.description = result.hashtags.join(' ');
    } else if (result.storeName) {
      formData.value.description = `#${result.storeName.replace(/[^a-zа-яёA-ZА-ЯЁ0-9]/g, '').toLowerCase()}`;
    }
    if (result.date) {
      formData.value.date = new Date(result.date).getTime();
    }
  }

  const photoStep = usePhotoStep(handleOcrResult, goNext, () =>
    reducedMotion.value === 'reduce' ? 0 : DEVELOP_MS,
  );

  /** «Переснять»: сразу к чистой камере, а не к кадрам, которые не прочитались. */
  function retakePhoto() {
    photoStep.resetPhoto();
    currentStep.value = STEP.capture;
  }

  // Ручной режим: без фото и OCR — сразу к позициям с одной пустой строкой
  const manualMode = ref(false);

  function startManualMode(defaultCurrency: string) {
    manualMode.value = true;
    currency.value = defaultCurrency;
    formData.value.currency = defaultCurrency;
    setOcrTotalAmount(null);
    if (items.value.length === 0) {
      itemsStep.addItem();
    }
    goNext();
  }

  /** Пустую строку возвращать незачем: она уходит без полосы «Вернуть». */
  function deleteItem(id: string) {
    const item = items.value.find((i) => i.id === id);
    if (item && isBlankItem(item)) items.value = items.value.filter((i) => i.id !== id);
    else removedItems.remove(id);
  }

  // Удаление участника сбрасывает его и как выбранного плательщика чека
  function removeParticipantAndSyncPayer(id: string) {
    participantsStep.removeParticipant(id);
    if (submitStep.payerId.value === id) {
      submitStep.payerId.value = null;
    }
  }

  return {
    // Step state
    currentStep,
    goNext,
    goBack,
    goToStep,
    firstInvalidItem,
    retakePhoto,
    // Step 1
    ...photoStep,
    // Step 2
    ...itemsStep,
    // Step 3
    ...participantsStep,
    // Step 4
    ...submitStep,
    // «Как в прошлый раз»
    lastParty,
    restoreLastParty,
    // Ручной режим
    manualMode,
    startManualMode,
    // Черновик
    freshDraft,
    restoreDraft,
    discardDraft,
    // Строки листа вместе с полосами «удалено — Вернуть»
    sheetRows: removedItems.rows,
    deleteItem,
    restoreItem: removedItems.restore,
    splitItem: (id: string, firstQty: number) =>
      removedItems.replaceRow(id, () => itemsStep.splitItem(id, firstQty)),
    explodeItem: (id: string) => removedItems.replaceRow(id, () => itemsStep.explodeItem(id)),
    // Overrides
    removeParticipant: removeParticipantAndSyncPayer,
  };
}
