<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { UBadge, UIcon, UToggle } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import type { ReceiptCharge } from '../../model/types';

const props = defineProps<{
  charge: ReceiptCharge;
  amount: number;
  currency: string;
  /** Строку посчитало приложение, а не пользователь — помечаем, иначе читается как баг. */
  auto?: boolean;
  /** Режимы «Кто» и «Оплата»: сбор только показываем. */
  readonly?: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
  updatePercent: [percent: number];
  updateAmount: [amount: number];
  remove: [];
}>();

const isEditing = ref(false);
const input = useTemplateRef<HTMLInputElement>('input');

const value = computed(() =>
  props.charge.type === 'percent' ? props.charge.percent : props.charge.amount,
);
const amountText = computed(() => {
  const shown = props.charge.type === 'amount' ? props.charge.amount : props.amount;
  return `+${formatCurrency(shown, props.currency, { showSymbol: false })}`;
});

function startEditing() {
  isEditing.value = true;
  nextTick(() => input.value?.select());
}

function handleInput(event: Event) {
  const next = parseFloat((event.target as HTMLInputElement).value);
  if (isNaN(next) || next < 0) return;
  if (props.charge.type === 'amount') emit('updateAmount', next);
  else emit('updatePercent', next);
}

const EDIT_BUTTON =
  'flex h-11 min-w-11 shrink-0 items-center justify-center rounded-md px-1 font-mono text-body-sm font-semibold tabular-nums text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-primary-hover';
const EDIT_INPUT =
  'h-11 shrink-0 rounded-md border border-primary/40 bg-primary/10 px-1.5 text-right font-mono text-body-sm font-semibold tabular-nums text-primary outline-none focus:border-primary dark:text-primary-hover';
</script>

<template>
  <div
    data-testid="charge-row"
    :class="
      cn(
        'flex min-h-11 items-center gap-1 transition-opacity duration-150',
        !charge.enabled && 'opacity-50',
      )
    "
  >
    <UToggle
      v-if="!readonly"
      :model-value="charge.enabled"
      :aria-label="`${charge.enabled ? 'Выключить' : 'Включить'} ${charge.label}`"
      class="mr-1 h-11 shrink-0 items-center"
      @update:model-value="emit('toggle')"
    />

    <div class="flex min-w-0 flex-1 items-center gap-1">
      <span class="min-w-0 text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
        {{ charge.label }}
        <UBadge v-if="auto" size="xs" class="ml-0.5">авто</UBadge>
      </span>

      <template v-if="charge.type === 'percent'">
        <span
          v-if="readonly"
          class="font-mono text-body-sm tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ charge.percent }}%
        </span>
        <button
          v-else-if="!isEditing"
          type="button"
          :aria-label="`${charge.label}, изменить процент: ${charge.percent}%`"
          :class="EDIT_BUTTON"
          @click="startEditing"
        >
          {{ charge.percent }}%
        </button>
        <input
          v-else
          ref="input"
          :value="value"
          type="number"
          inputmode="decimal"
          min="0"
          max="100"
          step="0.1"
          :aria-label="`${charge.label}, процент`"
          :class="cn(EDIT_INPUT, 'w-16')"
          @input="handleInput"
          @blur="isEditing = false"
          @keydown.enter="isEditing = false"
        />
      </template>
    </div>

    <button
      v-if="!readonly && charge.type === 'amount' && !isEditing"
      type="button"
      :aria-label="`${charge.label}, изменить сумму: ${amountText}`"
      :class="EDIT_BUTTON"
      @click="startEditing"
    >
      {{ amountText }}
    </button>
    <input
      v-else-if="!readonly && charge.type === 'amount'"
      ref="input"
      :value="value"
      type="number"
      inputmode="decimal"
      min="0"
      step="1"
      :aria-label="`${charge.label}, сумма`"
      :class="cn(EDIT_INPUT, 'w-28')"
      @input="handleInput"
      @blur="isEditing = false"
      @keydown.enter="isEditing = false"
    />
    <span
      v-else
      class="shrink-0 font-mono text-body-sm font-medium tabular-nums text-text-primary-light dark:text-text-primary-dark"
    >
      {{ amountText }}
    </span>

    <button
      v-if="!readonly"
      type="button"
      :aria-label="`Удалить ${charge.label}`"
      class="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-tertiary-light transition-colors hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-tertiary-dark"
      @click="emit('remove')"
    >
      <UIcon name="close" size="xs" />
    </button>
  </div>
</template>
