<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import { useHaptics } from '@/shared/lib/haptics';
import { useToast } from '@/shared/lib/composables/useToast';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import type { MissingPayment, PaymentField } from '../model/missingPayment';
import { countItems, itemProblem } from '../model/receiptText';
import { modeOfStep, SHEET_MODE_ORDER, STEP, type ReceiptStep } from '../model/sheetModes';
import { useAssignBrush } from '../model/useAssignBrush';
import { useBoardDialogs } from '../model/useBoardDialogs';
import { canSplitItem, isBlankItem } from '../model/useItemsStep';
import type { ReceiptWizard } from '../model/useReceiptWizard';
import { useRecordSequence } from '../model/useRecordSequence';
import type { ReceiptItem } from '../model/types';
import AddChargeSheet from './AddChargeSheet.vue';
import ChargeTotals from './ChargeTotals.vue';
import ItemEditorSheet from './ItemEditorSheet.vue';
import ParticipantsDrawer from './ParticipantsDrawer.vue';
import ReceiptHeader from './ReceiptHeader.vue';
import ReceiptSuccess from './ReceiptSuccess.vue';
import SmoothHeight from './SmoothHeight.vue';
import SplitItemSheet from './SplitItemSheet.vue';
import ReceiptDock from './dock/ReceiptDock.vue';
import ItemsList from './items/ItemsList.vue';
import MismatchNotice from './items/MismatchNotice.vue';
import { useMotion } from './motion';
import OperationMismatch from './payment/OperationMismatch.vue';
import PaymentFields from './payment/PaymentFields.vue';
import RecordOutcome from './payment/RecordOutcome.vue';
import AssignList from './people/AssignList.vue';
import PeopleColumn from './people/PeopleColumn.vue';
import PeopleEmpty from './people/PeopleEmpty.vue';
import UnassignedBar from './people/UnassignedBar.vue';
import SplitList from './split/SplitList.vue';

/** Шаги 2–4 мастера: шапка и панель стоят на месте, между ними меняется список. */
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

const emit = defineEmits<{ back: [] }>();

// Состав мастера за время жизни экрана не меняется, меняются только значения внутри
const {
  currentStep,
  items,
  participants,
  participantSummaries,
  unassignedCount,
  firstInvalidItem,
  lastParty,
  charges,
  subtotal,
  totalAmount,
  ocrTotalAmount,
  totalMismatch,
  currency,
  isSubmitting,
  isSuccess,
  submitError,
  goToStep,
} = props.wizard;

const { trigger } = useHaptics();
const { toast } = useToast();
const isDesktop = useIsDesktop();
const { isCalm } = useMotion();

const mode = computed(() => modeOfStep(currentStep.value));

/** Пока фото гаснет, чек под ним виден, но ещё не отвечает на нажатия. */
const isSettled = computed(() => currentStep.value !== STEP.capture);
const isLocked = computed(() => isSubmitting.value || isSuccess.value || !isSettled.value);

// Строки только что распознанного чека приходят по очереди, дальше список обычный
const CASCADE_MS = 1500;
const isFresh = ref(props.wizard.isDeveloping.value);
useTimeoutFn(() => (isFresh.value = false), CASCADE_MS);

const phase = useRecordSequence(isSuccess);

const board = useTemplateRef<HTMLElement>('board');

const { openDialog, dialogItemId, dialogItem, openForItem, syncDialog, dismissDialog } =
  useBoardDialogs(items);

const { brushId, unassignedOnly, selectPerson } = useAssignBrush({
  mode,
  participants,
  unassignedCount,
});

/** Раскрытое поле оплаты на телефоне. */
const openField = ref<PaymentField | null>(null);

/** Вперёд список уезжает влево, назад — вправо. */
const direction = ref(1);
watch(mode, (next, previous) => {
  direction.value = SHEET_MODE_ORDER.indexOf(next) > SHEET_MODE_ORDER.indexOf(previous) ? 1 : -1;
  openField.value = null;
});

/** Что слышит диктор: проявку, удаление строки и запись глазами не видно. */
const announcement = ref('');
watch(
  isSettled,
  (settled) => {
    if (!settled || props.wizard.manualMode.value) return;
    announcement.value = `Чек на листе: ${countItems(items.value.length)}`;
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

function addItem() {
  props.wizard.addItem();
  const added = items.value.at(-1);
  if (added) openForItem('edit', added.id);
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
  const item = items.value.find((i) => i.id === id);
  if (!item) return;
  props.wizard.deleteItem(id);
  if (isBlankItem(item)) return;
  announcement.value = `Удалено: ${item.name.trim() || 'позиция'}. Рядом кнопка «Вернуть»`;
}

function restoreItem(id: string) {
  props.wizard.restoreItem(id);
  const item = items.value.find((i) => i.id === id);
  announcement.value = `Возвращено: ${item?.name.trim() || 'позиция'}`;
}

// Ручной ввод начинается с одной пустой позиции: её сразу и заполняют
const [firstItem] = items.value;
if (props.wizard.manualMode.value && firstItem && isBlankItem(firstItem)) {
  openForItem('edit', firstItem.id);
}

// Позицию добавили и ничего не вписали: пустая строка в чеке не нужна
watch(openDialog, (_, previous) => {
  if (previous === 'edit' && dialogItem.value && isBlankItem(dialogItem.value)) {
    deleteItem(dialogItem.value.id);
  }
});

// Позиция, из-за которой не пустило дальше; отметка гаснет, когда её исправили
const blockedItemId = ref<string | null>(null);
const invalidItem = computed(() =>
  firstInvalidItem.value?.id === blockedItemId.value ? firstInvalidItem.value : null,
);

const dockError = computed(() => {
  if (invalidItem.value) return itemProblem(invalidItem.value)?.text ?? null;
  if (!submitError.value || mode.value !== 'payment') return null;
  return `Чек не записан: ${submitError.value.replace(/[\s:.]+$/, '')}. Попробуйте ещё раз.`;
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
    board.value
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

function pickPerson(id: string) {
  trigger('selection');
  selectPerson(id);
}

function showMyItems() {
  const me = participants.value.find((person) => person.isMe);
  if (me) selectPerson(me.id);
  else openDialog.value = 'people';
  goTo(STEP.people);
}

function showMissing(target: MissingPayment['target']) {
  trigger('selection');
  if (target === 'my-items') showMyItems();
  else if (target === 'items') goTo(STEP.items);
  else if (!isDesktop.value) openField.value = target;
  else flashField(target);
}

/** Поле может быть уже на экране — тогда прокрутки нет, и ответ на нажатие даёт только мигание. */
function flashField(field: PaymentField) {
  const section = board.value?.querySelector(`[data-field="${field}"]`);
  section?.scrollIntoView?.({ block: 'nearest', behavior: isCalm.value ? 'auto' : 'smooth' });
  if (!isCalm.value) section?.animate?.({ opacity: [1, 0.3, 1] }, { duration: 450, iterations: 2 });
}

function submit() {
  trigger('selection');
  openField.value = null;
  props.wizard.handleSubmit();
}

const SCROLLER =
  'no-scrollbar absolute inset-0 overflow-y-auto overscroll-contain bg-background-light dark:bg-background-dark';
/** На компьютере колонка не шире 35rem и стоит по центру. */
const COLUMN = 'px-[max(1.75rem,calc(50%-17.5rem))]';
const pageClass = computed(() =>
  cn(SCROLLER, isDesktop.value ? [COLUMN, 'pb-6 pt-4.5'] : 'px-4 pb-4'),
);

defineExpose({ dismissDialog });
</script>

<template>
  <!-- clip, а не hidden: hidden прокручивается фокусом в поле, и экран остаётся сдвинутым -->
  <div
    ref="board"
    :class="
      cn(
        'absolute inset-0 overflow-clip',
        isDesktop
          ? 'grid grid-cols-[minmax(0,1fr)_23.75rem] grid-rows-[auto_minmax(0,1fr)]'
          : 'flex flex-col',
      )
    "
    data-testid="receipt-board"
  >
    <p class="sr-only" aria-live="polite" data-testid="board-announcement">{{ announcement }}</p>

    <ReceiptHeader
      :mode="mode"
      :locked="isLocked"
      :inert="!isSettled || phase === 'done'"
      :aria-hidden="!isSettled || undefined"
      @back="emit('back')"
      @go="goTo"
    />

    <main
      class="relative min-h-0 flex-1 overflow-clip"
      :style="{ '--step-direction': direction }"
      :inert="isLocked"
    >
      <Transition :name="isDesktop ? 'step-fade' : 'step'">
        <div v-if="mode === 'items'" key="items" :class="pageClass" data-testid="sheet-scroller">
          <ItemsList
            :wizard="wizard"
            :invalid-item-id="invalidItem?.id ?? null"
            :cascade="isFresh"
            @edit="openEditor"
            @split="openSplit"
            @delete="deleteItem"
            @restore="restoreItem"
            @add="addItem"
            @add-charge="openDialog = 'charge'"
          />
        </div>

        <div
          v-else-if="mode === 'people' && participants.length === 0"
          key="empty"
          :class="pageClass"
        >
          <PeopleEmpty
            :last-party="lastParty"
            @manage="openDialog = 'people'"
            @restore="wizard.restoreLastParty"
          />
        </div>

        <div
          v-else-if="mode === 'people'"
          key="people"
          :class="
            cn(
              'absolute inset-0 grid bg-background-light dark:bg-background-dark',
              !isDesktop && 'grid-cols-[7rem_minmax(0,1fr)] gap-x-2.5 pl-1.5',
            )
          "
        >
          <PeopleColumn
            v-if="!isDesktop"
            class="no-scrollbar overflow-y-auto overscroll-contain bg-background-light dark:bg-background-dark"
            :summaries="participantSummaries"
            :brush-id="brushId"
            :currency="currency"
            @select="pickPerson"
            @manage="openDialog = 'people'"
          />
          <AssignList
            :class="
              cn(
                'no-scrollbar overflow-y-auto overscroll-contain pb-3',
                isDesktop ? [COLUMN, 'pt-1.5'] : 'pr-4',
              )
            "
            data-testid="sheet-scroller"
            :wizard="wizard"
            :brush-id="brushId"
            :unassigned-only="unassignedOnly"
          />
        </div>

        <div v-else key="payment" :class="pageClass" data-testid="sheet-scroller">
          <SplitList :wizard="wizard" />
        </div>
      </Transition>
    </main>

    <ReceiptDock
      :wizard="wizard"
      :mode="mode"
      :error="dockError"
      :fresh="isFresh"
      :inert="!isSettled"
      @go="goTo"
      @submit="submit"
      @fix="showMissing"
    >
      <template v-if="mode === 'items'">
        <SmoothHeight :class="cn(isDesktop ? 'px-5' : 'px-4')">
          <MismatchNotice
            v-if="totalMismatch && ocrTotalAmount"
            :mismatch="totalMismatch"
            :ocr-total-amount="ocrTotalAmount"
            :currency="currency"
            @add-diff="wizard.addDiffAsItem"
            @dismiss="wizard.dismissMismatch"
          />
        </SmoothHeight>
        <ChargeTotals
          v-if="isDesktop"
          class="mt-3 border-t-0 px-5"
          :charges="charges"
          :subtotal="subtotal"
          :currency="currency"
        />
      </template>

      <template v-else-if="mode === 'people' && participants.length > 0">
        <PeopleColumn
          v-if="isDesktop"
          class="no-scrollbar min-h-0 flex-1 overflow-y-auto bg-card-light px-3.5 pt-3 dark:bg-card-dark"
          :summaries="participantSummaries"
          :brush-id="brushId"
          :currency="currency"
          @select="pickPerson"
          @manage="openDialog = 'people'"
        />
        <UnassignedBar v-model:unassigned-only="unassignedOnly" :wizard="wizard" />
      </template>

      <div
        v-else-if="mode === 'payment'"
        :class="
          cn('flex min-h-0 flex-col', isDesktop ? 'overflow-y-auto px-5 pt-3.5' : 'px-4 pt-2.5')
        "
      >
        <OperationMismatch
          :total-amount="totalAmount"
          :expected-amount="expectedAmount"
          :currency="currency"
        />
        <PaymentFields
          v-model:open-field="openField"
          :wizard="wizard"
          :accounts="accounts"
          :categories="categories"
          :payer-locked="payerLocked"
        />
      </div>

      <template v-if="mode === 'payment'" #outcome>
        <RecordOutcome class="-mt-2" :wizard="wizard" />
      </template>
    </ReceiptDock>

    <div
      v-if="phase !== 'idle'"
      class="absolute inset-0 z-20 flex items-center justify-center bg-background-light/80 dark:bg-background-dark/80"
      aria-hidden="true"
      data-testid="record-stamp"
    >
      <span
        class="stamp rounded-xl border-[3px] border-success px-5 pb-2.5 pt-2 text-3xl font-bold tracking-tight text-success"
      >
        Записано
      </span>
    </div>

    <ItemEditorSheet
      :open="openDialog === 'edit'"
      :item="dialogItem"
      :currency="currency"
      :show-problem="!!invalidItem && invalidItem.id === dialogItemId"
      @update:open="syncDialog('edit', $event)"
      @save="saveItem"
      @split="dialogItemId && openSplit(dialogItemId)"
      @delete="dialogItemId && deleteItem(dialogItemId)"
    />
    <SplitItemSheet
      :open="openDialog === 'split'"
      :item="dialogItem"
      :currency="currency"
      @update:open="syncDialog('split', $event)"
      @explode="dialogItemId && wizard.explodeItem(dialogItemId)"
      @confirm="dialogItemId && wizard.splitItem(dialogItemId, $event)"
    />
    <AddChargeSheet
      :open="openDialog === 'charge'"
      :charges="charges"
      :subtotal="subtotal"
      :currency="currency"
      @update:open="syncDialog('charge', $event)"
      @add="wizard.addCharge"
    />
    <ParticipantsDrawer
      :open="openDialog === 'people'"
      :participants="participants"
      :assigned-counts="assignedCounts"
      :last-party="lastParty"
      @update:open="syncDialog('people', $event)"
      @add="wizard.addParticipant"
      @remove="wizard.removeParticipant"
      @set-paid-by="wizard.setPaidBy"
      @restore-last-party="wizard.restoreLastParty"
    />

    <ReceiptSuccess
      :link-open="openDialog === 'link'"
      :wizard="wizard"
      :accounts="accounts"
      :visible="phase === 'done'"
      :done-route="doneRoute"
      :done-label="doneLabel"
      @open-link="openDialog = 'link'"
      @update:link-open="syncDialog('link', $event)"
    />
  </div>
</template>

<style scoped>
/* Прежний список гаснет раньше, чем новый проявился: два текста друг на друга не ложатся */
.step-enter-active,
.step-fade-enter-active {
  transition:
    opacity 260ms 80ms ease-out,
    transform 260ms 80ms var(--ease-out-quint, ease-out);
}
.step-leave-active,
.step-fade-leave-active {
  transition:
    opacity 90ms ease-in,
    transform 90ms ease-in;
}
.step-enter-from,
.step-leave-to,
.step-fade-enter-from,
.step-fade-leave-to {
  opacity: 0;
}
.step-enter-from {
  transform: translateX(calc(var(--step-direction) * 28px));
}
.step-leave-to {
  transform: translateX(calc(var(--step-direction) * -18px));
}

.stamp {
  transform: rotate(-7deg);
  animation: stamp-in 260ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes stamp-in {
  from {
    opacity: 0;
    transform: rotate(-7deg) scale(1.7);
  }
}

@media (prefers-reduced-motion: reduce) {
  .step-enter-active,
  .step-leave-active,
  .step-fade-enter-active,
  .step-fade-leave-active {
    transition: none;
  }
  .stamp {
    animation: none;
  }
}
</style>
