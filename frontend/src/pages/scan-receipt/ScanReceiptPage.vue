<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { useTelegramBackButton } from '@/shared/lib/telegram/useTelegramBackButton';
import { CaptureStage, ReceiptBoard, STEP, useReceiptWizard } from '@/features/scan-receipt';
import { useAccounts } from '@/entities/account';
import { useCategories } from '@/entities/category';

const router = useRouter();
const route = useRoute();
const { userId } = useCurrentUser();

// When opened from the Telegram-import confirmation flow, this carries the
// imported op id (confirmed on submit) so the user returns to the inbox.
const importedId = computed(() => {
  const raw = route.query.importedId;
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
});

// When opened from the Telegram-import flow, the expected operation amount is
// passed along so the payment mode can warn if the receipt total diverges from it.
const expectedAmount = computed<number | null>(() => {
  const raw = route.query.expectedAmount;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
});

// «Сбор по операции» считается только в одной валюте; ссылка без неё
// оставляет предупреждение, но без авто-сбора.
const expectedOp = computed<{ amount: number; currency: string } | null>(() => {
  const amount = expectedAmount.value;
  const rawCurrency = route.query.expectedCurrency;
  if (amount === null) return null;
  if (typeof rawCurrency !== 'string' || rawCurrency.length === 0) return null;
  return { amount, currency: rawCurrency };
});

const wizard = useReceiptWizard(
  () => userId.value,
  () => importedId.value,
  () => expectedOp.value,
);
const { currentStep, isDeveloping, isSubmitting, isSuccess } = wizard;

const { accounts } = useAccounts(userId);
const { expenseCategories } = useCategories(userId);
const { currency: userCurrency } = useUserCurrency();

const doneRoute = computed(() =>
  importedId.value ? ROUTE_NAMES.IMPORT_INBOX : ROUTE_NAMES.DASHBOARD,
);

const board = useTemplateRef('board');
const isCapturing = computed(() => currentStep.value === STEP.capture);
// Чек лежит под съёмкой уже во время проявки: она гаснет над ним, а не над пустым фоном
const hasSheet = computed(() => !isCapturing.value || isDeveloping.value);

// Баннер «Продолжить прошлый чек?» на съёмке
const draftBanner = computed(() => {
  const draft = wizard.freshDraft.value;
  if (!draft) return null;
  return {
    itemCount: draft.items.length,
    totalAmount: draft.totalAmount ?? 0,
    currency: draft.currency,
  };
});

function handleBack() {
  if (isSubmitting.value || board.value?.dismissDialog()) return;
  if (isSuccess.value) router.replace({ name: doneRoute.value });
  // Чек уже проступил: «назад» только обрывает проявку, иначе распознанное пропадёт
  else if (isDeveloping.value) wizard.finishDeveloping();
  else if (isCapturing.value) router.back();
  else wizard.goBack();
}

useTelegramBackButton(handleBack);
</script>

<template>
  <div
    class="relative h-full min-h-0 w-full flex-1 overflow-hidden bg-background-light dark:bg-background-dark"
  >
    <ReceiptBoard
      v-if="hasSheet"
      ref="board"
      :wizard="wizard"
      :accounts="accounts ?? []"
      :categories="expenseCategories"
      :expected-amount="expectedAmount"
      :payer-locked="!!importedId"
      :done-route="doneRoute"
      :done-label="importedId ? 'К инбоксу' : 'На главную'"
      @back="handleBack"
    />

    <Transition name="capture">
      <CaptureStage
        v-if="isCapturing"
        class="absolute inset-0 z-20"
        :preview-urls="wizard.previewUrls.value"
        :is-ocr-loading="wizard.isOcrLoading.value"
        :is-ocr-success="wizard.isOcrSuccess.value"
        :is-developing="isDeveloping"
        :ocr-error="wizard.ocrError.value"
        :draft="draftBanner"
        @back="handleBack"
        @add-file="wizard.addFile"
        @remove-file="wizard.removeFile"
        @reset-photo="wizard.resetPhoto"
        @scan="wizard.scanReceipt"
        @skip-develop="wizard.finishDeveloping"
        @open-sheet="wizard.goNext"
        @manual="wizard.startManualMode(userCurrency)"
        @continue-draft="wizard.restoreDraft"
        @discard-draft="wizard.discardDraft"
      />
    </Transition>
  </div>
</template>

<style scoped>
.capture-enter-active,
.capture-leave-active {
  transition: opacity 200ms ease-out;
}
.capture-enter-from,
.capture-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .capture-enter-active,
  .capture-leave-active {
    transition: none;
  }
}
</style>
