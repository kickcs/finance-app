<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { UBadge, UIcon, UToggle } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { MAX_CHARGE_PERCENT } from '../../model/constants';
import { decimalText, plainAmount } from '../../model/receiptText';
import type { ReceiptCharge } from '../../model/types';
import NumberField from '../fields/NumberField.vue';
import { ACCENT, FIELD, FOCUS_RING, INK, MUTED } from '../styles';

const props = defineProps<{
  charge: ReceiptCharge;
  /** Сколько сбор даёт в деньгах; у выключенного — сколько дал бы. */
  amount: number;
  currency: string;
  /** Строку посчитало приложение, а не пользователь: без пометки она читается как ошибка. */
  auto: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
  updatePercent: [percent: number];
  updateAmount: [amount: number];
  remove: [];
}>();

const field = useTemplateRef('field');
const isEditing = ref(false);

const isPercent = computed(() => props.charge.type === 'percent');
const value = computed(() =>
  props.charge.type === 'percent' ? props.charge.percent : props.charge.amount,
);
const amountText = computed(() => `+${plainAmount(props.amount, props.currency)}`);

async function startEditing() {
  isEditing.value = true;
  await nextTick();
  field.value?.focus();
  field.value?.select();
}

function update(next: number) {
  if (isPercent.value) emit('updatePercent', next);
  else emit('updateAmount', next);
}
</script>

<template>
  <div data-testid="charge-row" class="flex min-h-12 items-center gap-2.5">
    <UToggle
      :model-value="charge.enabled"
      :aria-label="charge.label"
      class="h-11 shrink-0 items-center"
      @update:model-value="emit('toggle')"
    />
    <span
      :class="
        cn(
          'min-w-0 flex-1 break-words leading-snug transition-colors duration-200',
          charge.enabled ? INK : MUTED,
        )
      "
    >
      {{ charge.label }}
      <UBadge v-if="auto" size="xs" class="ml-0.5">авто</UBadge>
    </span>

    <NumberField
      v-if="isEditing"
      ref="field"
      :model-value="value"
      :max="isPercent ? MAX_CHARGE_PERCENT : undefined"
      :aria-label="`${charge.label}, ${isPercent ? 'процент' : 'сумма'}`"
      :class="cn(FIELD, 'h-11 w-26 text-right font-semibold')"
      @update:model-value="update"
      @blur="isEditing = false"
      @keydown.enter="isEditing = false"
    />
    <button
      v-else
      type="button"
      :aria-label="`Изменить: ${charge.label}, ${isPercent ? `${decimalText(value)}%` : amountText}`"
      :class="
        cn(
          'flex min-h-11 flex-col items-end justify-center rounded-md font-semibold leading-tight tabular-nums transition-colors duration-200',
          FOCUS_RING,
          charge.enabled ? INK : MUTED,
        )
      "
      @click="startEditing"
    >
      <span v-if="isPercent" :class="cn('text-body-sm', ACCENT)">{{ decimalText(value) }}%</span>
      <span :class="cn(!charge.enabled && 'line-through', charge.enabled && !isPercent && ACCENT)">
        {{ amountText }}
      </span>
    </button>

    <button
      type="button"
      :aria-label="`Удалить: ${charge.label}`"
      :class="
        cn(
          '-ml-2.5 -mr-3.5 flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:text-danger dark:hover:text-danger',
          MUTED,
          FOCUS_RING,
        )
      "
      @click="emit('remove')"
    >
      <UIcon name="close" size="xs" />
    </button>
  </div>
</template>
