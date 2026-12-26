<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useElementSize, usePreferredReducedMotion } from '@vueuse/core';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import { useHaptics } from '@/shared/lib/haptics';
import { pluralize } from '@/shared/lib/format/pluralize';
import { useToast } from '@/shared/lib/composables/useToast';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { ALL_PARTICIPANTS_ID } from '../model/constants';
import { modeOfStep, STEP, type ReceiptStep } from '../model/sheetModes';
import { useBoardDialogs } from '../model/useBoardDialogs';
import { canSplitItem } from '../model/useItemsStep';
import type { ReceiptWizard } from '../model/useReceiptWizard';
import { SHEET_LEAVE_MS, useRecordSequence } from '../model/useRecordSequence';
import { useSheetFocus } from '../model/useSheetFocus';
import type { ReceiptItem } from '../model/types';
import AddChargeSheet from './AddChargeSheet.vue';
import ItemEditorSheet from './ItemEditorSheet.vue';
import ParticipantsDrawer from './ParticipantsDrawer.vue';
import ReceiptSuccess from './ReceiptSuccess.vue';
import SplitItemModal from './SplitItemModal.vue';
import ItemsPanel from './dock/ItemsPanel.vue';
import PaymentPanel from './dock/PaymentPanel.vue';
import PeoplePanel from './dock/PeoplePanel.vue';
import PeopleStrip from './dock/PeopleStrip.vue';
import ReceiptDock from './dock/ReceiptDock.vue';
import ReceiptSheet from './sheet/ReceiptSheet.vue';

/** Лист чека и панель под ним: шаги 2–4 мастера на одном экране. */
const props = defineProps<{
  wizard: ReceiptWizard;
  accounts: AccountWithBalances[];
  categories: Category[];
  expectedAmount: number | null;
  /** Чек привязан к операции из импорта: платил точно владелец счёта. */
  payerLocked: boolean;
  doneRoute: string;
  doneLabel: string;
}>();

// Состав мастера за время жизни экрана не меняется, меняются только значения внутри
const {
  currentStep,
  items,
  participants,
  participantSummaries,
  unassignedCount,
  firstInvalidItem,
  lastParty,
  formData,
  payerId,
  isSubmitting,
  isSuccess,
  isFormValid,
  submitError,
  goToStep,
  toggleItemParticipant,
} = props.wizard;

const { trigger } = useHaptics();
const { toast } = useToast();
const isDesktop = useIsDesktop();
const reducedMotion = usePreferredReducedMotion();

const mode = computed(() => modeOfStep(currentStep.value));

/** Во время проявки лист лежит с наклоном, а панели ещё нет. */
const isSettled = computed(() => currentStep.value !== STEP.capture);

const phase = useRecordSequence(isSuccess, () => reducedMotion.value === 'reduce');
const isLeaving = computed(() => phase.value === 'leaving' || phase.value === 'done');

const dock = useTemplateRef('dock');
const scroller = useTemplateRef<HTMLElement>('scroller');
const { height: dockHeight } = useElementSize(
  computed(() => dock.value?.$el as HTMLElement | undefined),
  undefined,
  { box: 'border-box' },
);
/** Отступ под панель: на компьютере она сбоку, а после записи уезжает, но лист не должен прыгнуть. */
const lastDockHeight = ref(0);
watch(dockHeight, (height) => {
  if (height > 0) lastDockHeight.value = height;
});
const bottomInset = computed(() => (isDesktop.value ? 28 : lastDockHeight.value + 28));

const { openDialog, dialogItemId, dialogItem, openForItem, syncDialog, dismissDialog } =
  useBoardDialogs(items);

const { brushId, expandedIds, unassignedOnly, activeIds, focusId, selectPerson } = useSheetFocus({
  mode,
  participants,
  unassignedCount,
});

/** Что слышит диктор: проявку, удаление строки и запись глазами не видно. */
const announcement = ref('');
watch(
  isSettled,
  (settled) => {
    if (!settled || props.wizard.manualMode.value) return;
    const count = items.value.length;
    announcement.value = `Чек на листе: ${count} ${pluralize(count, 'позиция', 'позиции', 'позиций')}`;
  },
  { flush: 'post' },
);
watch(phase, (next) => {
  if (next === 'stamped') announcement.value = 'Чек записан';
});

function openEditor(id: string) {
  openForItem('edit', id);
  trigger('selection');
}

function openSplit(id: string) {
  const item = items.value.find((i) => i.id === id);
  if (!item) return;
  if (canSplitItem(item)) {
    openForItem('split', id);
    return;
  }
  toast({
    title: 'Нельзя разделить',
    description: 'В позиции слишком мало для деления на две строки.',
    variant: 'warning',
  });
}

function deleteItem(id: string) {
  const name = items.value.find((i) => i.id === id)?.name.trim() || 'позиция';
  props.wizard.deleteItem(id);
  announcement.value = `Удалено: ${name}. Рядом кнопка «Вернуть»`;
}

// Позиция, из-за которой не пустило дальше; отметка гаснет, когда её исправили
const blockedItemId = ref<string | null>(null);
const invalidItem = computed(() =>
  firstInvalidItem.value?.id === blockedItemId.value ? firstInvalidItem.value : null,
);

const dockError = computed(() => {
  if (invalidItem.value) {
    return invalidItem.value.name.trim()
      ? 'Цена позиции должна быть больше нуля'
      : 'Заполните название позиции';
  }
  if (!submitError.value || mode.value !== 'payment') return null;
  return `Не получилось записать: ${submitError.value.replace(/[\s:.]+$/, '')}. Попробуйте ещё раз.`;
});

function saveItem(updates: Partial<ReceiptItem>) {
  if (dialogItemId.value) props.wizard.updateItem(dialogItemId.value, updates);
}

async function goTo(step: ReceiptStep) {
  const from = currentStep.value;
  blockedItemId.value = null;
  const block = goToStep(step);
  if (!block) return;

  trigger('error');
  if (block === 'no-participants' && from === STEP.people) openDialog.value = 'people';
  const invalidId = firstInvalidItem.value?.id;
  if (block === 'invalid-item' && invalidId) {
    goToStep(STEP.items);
    blockedItemId.value = invalidId;
    openEditor(invalidId);
    await nextTick();
    scroller.value
      ?.querySelector(`[data-row-id="${invalidId}"]`)
      ?.scrollIntoView?.({ block: 'center' });
  }
}

// Участников нет и предложить прошлый состав нечего — сразу открываем выбор
watch(
  mode,
  () => {
    const hasSuggestion = participants.value.length > 0 || !!lastParty.value?.members?.length;
    if (mode.value === 'people' && !hasSuggestion) openDialog.value = 'people';
  },
  { immediate: true },
);

/** Сколько позиций назначено каждому — для подтверждения удаления. */
const assignedCounts = computed<Record<string, number>>(() =>
  Object.fromEntries(participantSummaries.value.map((p) => [p.id, p.itemCount])),
);

function markItem(id: string) {
  if (brushId.value) toggleItemParticipant(id, brushId.value);
  else openDialog.value = 'people';
}

function pickPerson(id: string) {
  trigger('selection');
  selectPerson(id);
}

const canContinue = computed(
  () =>
    ({
      items: items.value.length > 0,
      people: participants.value.length > 0,
      payment: isFormValid.value,
    })[mode.value],
);

const hint = computed(() => {
  if (mode.value !== 'payment') return null;
  if (!formData.value.accountId) return 'Выберите счёт';
  const paidByMe = !props.wizard.payer.value;
  return paidByMe && !formData.value.categoryId ? 'Выберите категорию' : null;
});

function submit() {
  trigger('selection');
  props.wizard.handleSubmit();
}

defineExpose({ dismissDialog });
</script>

<template>
  <!-- clip, а не hidden: hidden прокручивается фокусом в поле, и экран остаётся сдвинутым -->
  <div class="absolute inset-0 overflow-clip" data-testid="receipt-board">
    <p class="sr-only" aria-live="polite" data-testid="board-announcement">{{ announcement }}</p>

    <!-- На компьютере место под панель занято всегда: лист не прыгает, когда она приходит и уходит -->
    <div
      :class="cn('lane absolute inset-0', isDesktop && 'right-[25rem]')"
      :data-leaving="isLeaving || undefined"
      :style="{ '--leave-ms': `${SHEET_LEAVE_MS}ms` }"
      :inert="isSubmitting || isSuccess || !isSettled"
    >
      <div
        ref="scroller"
        data-testid="sheet-scroller"
        class="no-scrollbar absolute inset-0 overflow-y-auto overscroll-contain pt-[calc(4.25rem+var(--safe-area-inset-top))]"
        :style="{
          paddingBottom: `${bottomInset}px`,
          scrollPaddingBottom: `${bottomInset}px`,
        }"
      >
        <div
          :class="
            cn('sheet mx-auto w-full px-4', isDesktop ? 'sheet-desktop max-w-xl' : 'max-w-md')
          "
          :data-tilted="!isSettled || undefined"
        >
          <ReceiptSheet
            :mode="mode"
            :rows="wizard.sheetRows.value"
            :unassigned-only="unassignedOnly"
            :participants="participants"
            :charges="wizard.charges.value"
            :auto-charge-id="wizard.autoChargeId.value"
            :subtotal="wizard.subtotal.value"
            :charges-amount="wizard.chargesAmount.value"
            :total-amount="wizard.totalAmount.value"
            :currency="wizard.currency.value"
            :store-name="wizard.storeName.value"
            :date="formData.date"
            :manual-mode="wizard.manualMode.value"
            :invalid-item-id="invalidItem?.id ?? null"
            :focus-id="focusId"
            @edit-item="openEditor"
            @delete-item="deleteItem"
            @restore-item="wizard.restoreItem"
            @split-item="openSplit"
            @toggle-item="markItem"
            @toggle-item-for-all="toggleItemParticipant($event, ALL_PARTICIPANTS_ID)"
            @add-item="wizard.addItem"
            @retake="wizard.retakePhoto"
            @open-add-charge="openDialog = 'charge'"
            @toggle-charge="wizard.toggleCharge"
            @update-charge-percent="wizard.updateChargePercent"
            @update-charge-amount="wizard.updateChargeAmount"
            @remove-charge="wizard.removeCharge"
          />
        </div>
      </div>

      <div
        v-if="phase !== 'idle'"
        class="absolute inset-0 flex items-center justify-center"
        aria-hidden="true"
        data-testid="record-stamp"
      >
        <span
          class="stamp rounded-xl border-4 border-success bg-card-light/85 px-6 py-2 text-3xl font-bold text-success dark:bg-card-dark/85"
        >
          Записано
        </span>
      </div>
    </div>

    <Transition name="dock">
      <ReceiptDock
        v-if="isSettled && phase === 'idle'"
        ref="dock"
        :mode="mode"
        :total-amount="wizard.totalAmount.value"
        :charges-amount="wizard.chargesAmount.value"
        :currency="wizard.currency.value"
        :hint="hint"
        :error="dockError"
        :can-continue="canContinue"
        :is-submitting="isSubmitting"
        :is-recorded="isSuccess"
        @go="goTo"
        @submit="submit"
      >
        <template v-if="mode !== 'items' && participants.length > 0" #people>
          <PeopleStrip
            :summaries="participantSummaries"
            :currency="wizard.currency.value"
            :mode="mode"
            :active-ids="activeIds"
            @select="pickPerson"
            @manage="openDialog = 'people'"
          />
        </template>

        <ItemsPanel
          v-if="mode === 'items'"
          :total-amount="wizard.totalAmount.value"
          :ocr-total-amount="wizard.ocrTotalAmount.value"
          :total-mismatch="wizard.totalMismatch.value"
          :currency="wizard.currency.value"
          @add-diff-as-item="wizard.addDiffAsItem"
          @dismiss-mismatch="wizard.dismissMismatch"
        />
        <PeoplePanel
          v-else-if="mode === 'people'"
          v-model:unassigned-only="unassignedOnly"
          :participant-count="participants.length"
          :item-count="items.length"
          :unassigned-count="unassignedCount"
          :has-me="wizard.hasMe.value"
          :last-party="lastParty"
          @manage="openDialog = 'people'"
          @restore-last-party="wizard.restoreLastParty"
          @assign-all="wizard.assignAllToEveryone"
          @assign-rest-to-me="wizard.assignRestToMe"
        />
        <PaymentPanel
          v-else
          v-model:form-data="formData"
          v-model:payer-id="payerId"
          :summaries="participantSummaries"
          :participants="participants"
          :expanded-ids="expandedIds"
          :payer-locked="payerLocked"
          :debt-count="wizard.debtors.value.length"
          :my-share-total="wizard.myShareTotal.value"
          :unassigned-count="unassignedCount"
          :currency="wizard.currency.value"
          :accounts="accounts"
          :categories="categories"
          :total-amount="wizard.totalAmount.value"
          :expected-amount="expectedAmount"
        />
      </ReceiptDock>
    </Transition>

    <ItemEditorSheet
      :open="openDialog === 'edit'"
      :item="dialogItem"
      :currency="wizard.currency.value"
      @update:open="syncDialog('edit', $event)"
      @save="saveItem"
      @split="dialogItemId && openSplit(dialogItemId)"
      @delete="dialogItemId && deleteItem(dialogItemId)"
    />
    <SplitItemModal
      :open="openDialog === 'split'"
      :item="dialogItem"
      :currency="wizard.currency.value"
      @update:open="syncDialog('split', $event)"
      @explode="dialogItemId && wizard.explodeItem(dialogItemId)"
      @confirm="
        (firstQty) => {
          if (dialogItemId) wizard.splitItem(dialogItemId, firstQty);
          openDialog = null;
        }
      "
    />
    <AddChargeSheet
      :open="openDialog === 'charge'"
      :charges="wizard.charges.value"
      :currency="wizard.currency.value"
      @update:open="syncDialog('charge', $event)"
      @add="wizard.addCharge"
    />
    <ParticipantsDrawer
      :open="openDialog === 'people'"
      :participants="participants"
      :assigned-counts="assignedCounts"
      @update:open="syncDialog('people', $event)"
      @add="wizard.addParticipant"
      @remove="wizard.removeParticipant"
      @set-paid-by="wizard.setPaidBy"
    />

    <ReceiptSuccess
      :link-open="openDialog === 'link'"
      :wizard="wizard"
      :visible="phase === 'done'"
      :done-route="doneRoute"
      :done-label="doneLabel"
      @open-link="openDialog = 'link'"
      @update:link-open="syncDialog('link', $event)"
    />
  </div>
</template>

<style scoped>
.lane {
  transition: transform var(--leave-ms) cubic-bezier(0.55, 0, 0.85, 0.35);
}
.lane[data-leaving] {
  transform: translateY(-115%);
}

/* Лист ложится ровно, когда проявка закончилась */
.sheet {
  transform-origin: 50% 30%;
  transition: transform 700ms var(--ease-out-quint, ease-out);
}
.sheet[data-tilted] {
  transform: rotate(-2.6deg) scale(0.93);
}
/* Фото стоит по центру экрана, а лист — левее панели: сдвиг на половину её ширины */
.sheet-desktop[data-tilted] {
  transform: translateX(12.5rem) rotate(-2.6deg) scale(0.93);
}

.stamp {
  transform: rotate(-11deg);
  animation: stamp-in 260ms cubic-bezier(0.3, 0, 0.2, 1);
}
@keyframes stamp-in {
  from {
    opacity: 0;
    transform: rotate(-11deg) scale(2.1);
  }
}

.dock-enter-active {
  transition: transform 420ms var(--ease-out-quint, ease-out);
}
.dock-leave-active {
  transition: transform 260ms ease-in;
}
.dock-enter-from,
.dock-leave-to {
  transform: translateY(100%);
}

@media (prefers-reduced-motion: reduce) {
  .lane,
  .sheet,
  .dock-enter-active,
  .dock-leave-active {
    transition: none;
  }
  .stamp {
    animation: none;
  }
}
</style>
