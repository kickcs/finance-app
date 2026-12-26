<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { UIcon, SwipeableItem } from '@/shared/ui';
import { formatCurrency, formatNumberWithSpaces } from '@/shared/lib/format/currency';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { calcLineTotal, calcLineTotalWithCharges } from '../../model/calcLineTotal';
import { ALL_PARTICIPANTS_ID } from '../../model/constants';
import type { SheetMode } from '../../model/sheetModes';
import type { Participant, ReceiptCharge, ReceiptItem } from '../../model/types';
import RowPeople from './RowPeople.vue';

/**
 * Одна строка листа во всех режимах: слева всегда название и количество, справа —
 * цена или люди. Узел при смене режима остаётся тем же, поэтому лист не прыгает.
 */
const props = defineProps<{
  item: ReceiptItem;
  index: number;
  mode: SheetMode;
  currency: string;
  participants: Participant[];
  charges: ReceiptCharge[];
  subtotal: number;
  isInvalid?: boolean;
  /** Кисть в режиме «Кто» или раскрытый человек в «Оплате». */
  focusId?: string | null;
}>();

const emit = defineEmits<{
  edit: [];
  delete: [];
  split: [];
  toggle: [];
  toggleAll: [];
}>();

const isDesktop = useIsDesktop();
const swipeable = useTemplateRef<InstanceType<typeof SwipeableItem>>('swipeable');

watch(
  () => props.mode,
  () => swipeable.value?.resetSwipe(),
);

const name = computed(() => props.item.name.trim());
const quantity = computed(
  () => `${props.item.qty} × ${formatNumberWithSpaces(props.item.unitPrice) || 0}`,
);
const price = computed(() =>
  formatCurrency(calcLineTotal(props.item), props.currency, { showSymbol: false }),
);
const totalWithCharges = computed(() =>
  calcLineTotalWithCharges(props.item, props.charges, props.subtotal),
);

const assigned = computed(() =>
  props.item.assignedParticipantIds
    .map((id) => props.participants.find((p) => p.id === id))
    .filter((p): p is Participant => !!p),
);
const isForAll = computed(
  () => props.participants.length > 0 && assigned.value.length === props.participants.length,
);

const focused = computed(() => props.participants.find((p) => p.id === props.focusId) ?? null);
const isMarked = computed(() => {
  if (!props.focusId) return false;
  if (props.focusId === ALL_PARTICIPANTS_ID) return isForAll.value;
  return props.item.assignedParticipantIds.includes(props.focusId);
});

const showsPeople = computed(() => props.mode !== 'items');
const needsPerson = computed(
  () => showsPeople.value && props.participants.length > 0 && assigned.value.length === 0,
);

const markStyle = computed(() => {
  if (!showsPeople.value || !isMarked.value || !focused.value) return undefined;
  return { backgroundColor: `color-mix(in srgb, ${focused.value.color} 9%, transparent)` };
});

const actionLabel = computed(() => {
  const title = name.value || 'без названия';
  if (props.mode === 'items') return `Изменить позицию ${props.index + 1}: ${title}`;
  const who = props.focusId === ALL_PARTICIPANTS_ID ? 'всех' : (focused.value?.name ?? 'участника');
  return `${title}: отметить для ${who}`;
});

const ICON_BUTTON =
  'pointer-events-auto flex h-11 w-11 items-center justify-center rounded-lg text-text-tertiary-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-tertiary-dark';
</script>

<template>
  <SwipeableItem
    ref="swipeable"
    flush
    class="border-b border-dashed border-border-light dark:border-border-dark"
    :disabled="mode !== 'items'"
    :left-action="{ icon: 'delete', color: 'var(--color-danger)', label: 'Удалить' }"
    :right-action="{ icon: 'call_split', color: 'var(--color-primary)', label: 'Разделить' }"
    @action-left="emit('delete')"
    @action-right="emit('split')"
  >
    <div
      :class="
        cn(
          'relative flex min-h-[3.75rem] items-center gap-3 px-4 transition-colors duration-200',
          isInvalid && 'bg-danger-light',
          needsPerson && 'bg-warning/[0.06]',
        )
      "
      :style="markStyle"
    >
      <!-- Кнопка лежит под содержимым на всю строку: внутри неё нельзя держать другие кнопки -->
      <button
        v-if="mode !== 'payment'"
        type="button"
        data-testid="sheet-row-action"
        :aria-label="actionLabel"
        :aria-pressed="mode === 'people' ? isMarked : undefined"
        class="absolute inset-0 transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary active:bg-surface-light/60 dark:active:bg-surface-dark/60"
        @click="mode === 'items' ? emit('edit') : emit('toggle')"
      />

      <div class="pointer-events-none relative min-w-0 flex-1 py-2.5">
        <p
          :class="
            cn(
              'truncate text-sm font-medium',
              name
                ? 'text-text-primary-light dark:text-text-primary-dark'
                : 'italic text-text-tertiary-light dark:text-text-tertiary-dark',
              isInvalid && 'text-danger',
            )
          "
        >
          {{ name || 'Без названия' }}
        </p>
        <p
          class="truncate font-mono text-caption tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ quantity }}
        </p>
      </div>

      <div
        v-if="!showsPeople"
        key="price"
        class="row-side pointer-events-none relative flex shrink-0 items-center gap-1"
      >
        <span
          class="font-mono text-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
        >
          {{ price }}
        </span>
        <template v-if="isDesktop">
          <button
            type="button"
            :aria-label="`Разделить позицию ${index + 1}`"
            :class="cn(ICON_BUTTON, 'ml-2 hover:text-primary')"
            @click="emit('split')"
          >
            <UIcon name="call_split" size="sm" />
          </button>
          <button
            type="button"
            :aria-label="`Удалить позицию ${index + 1}`"
            :class="cn(ICON_BUTTON, 'hover:text-danger')"
            @click="emit('delete')"
          >
            <UIcon name="delete" size="sm" />
          </button>
        </template>
        <UIcon
          v-else
          name="chevron_right"
          size="xs"
          class="text-text-tertiary-light dark:text-text-tertiary-dark"
        />
      </div>

      <RowPeople
        v-else
        key="people"
        class="row-side relative"
        :people="assigned"
        :total="totalWithCharges"
        :currency="currency"
        :can-assign-all="mode === 'people' && participants.length > 1"
        :is-for-all="isForAll"
        :item-name="name || 'без названия'"
        @toggle-all="emit('toggleAll')"
      />
    </div>
  </SwipeableItem>
</template>

<style scoped>
.row-side {
  animation: row-side-in 200ms ease-out;
}
@keyframes row-side-in {
  from {
    opacity: 0;
    transform: translateX(10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .row-side {
    animation: none;
  }
}
</style>
