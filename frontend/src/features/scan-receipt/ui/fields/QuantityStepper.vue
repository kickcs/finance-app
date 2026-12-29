<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import { FOCUS_RING, INK, SURFACE } from '../styles';
import NumberField from './NumberField.vue';

const props = defineProps<{
  modelValue: number;
  label: string;
  lessLabel: string;
  moreLabel: string;
  max?: number;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const { trigger } = useHaptics();

/** Вес на весах печатают до граммов. */
const QTY_DECIMALS = 3;

const less = computed(() => stepped(-1));
const more = computed(() => stepped(1));

/** `null` — шаг увёл бы количество за границы. */
function stepped(delta: 1 | -1): number | null {
  const next = Number((props.modelValue + delta).toFixed(QTY_DECIMALS));
  return next > 0 && (props.max === undefined || next < props.max) ? next : null;
}

function step(next: number | null) {
  if (next === null) return;
  trigger('selection');
  emit('update:modelValue', next);
}

const BUTTON = `flex w-11 shrink-0 items-center justify-center rounded-xl transition-opacity disabled:opacity-35 ${FOCUS_RING}`;
</script>

<template>
  <div :class="cn('flex h-12 rounded-xl', SURFACE, INK)">
    <button
      type="button"
      :aria-label="lessLabel"
      :disabled="less === null"
      :class="BUTTON"
      @click="step(less)"
    >
      <UIcon name="remove" size="sm" />
    </button>
    <NumberField
      :model-value="modelValue"
      :max-decimals="QTY_DECIMALS"
      :aria-label="label"
      :class="
        cn(
          'w-0 min-w-0 flex-1 rounded-lg bg-transparent text-center text-base font-medium outline-none',
          FOCUS_RING,
        )
      "
      @update:model-value="emit('update:modelValue', $event)"
    />
    <button
      type="button"
      :aria-label="moreLabel"
      :disabled="more === null"
      :class="BUTTON"
      @click="step(more)"
    >
      <UIcon name="add" size="sm" />
    </button>
  </div>
</template>
