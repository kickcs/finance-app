<script setup lang="ts">
import { computed } from 'vue';
import { UIcon, IconBadge } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import type { ReviewType } from '../model/reviewRows';
import { CRYPTO_PURCHASE_COLOR } from '../model/cryptoPurchase';

const props = defineProps<{
  open: boolean;
  modelValue: ReviewType;
  /** Покупкой криптовалюты бывает только списание. */
  withCrypto?: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  'update:modelValue': [value: ReviewType];
}>();

const OPTIONS: { type: ReviewType; label: string; icon: string; color: string }[] = [
  { type: 'expense', label: 'Расход', icon: 'trending_down', color: '#ef4444' },
  { type: 'income', label: 'Доход', icon: 'trending_up', color: '#22c55e' },
  { type: 'transfer', label: 'Перевод', icon: 'swap_horiz', color: '#4f46e5' },
  {
    type: 'crypto',
    label: 'Покупка криптовалюты',
    icon: 'candlestick_chart',
    color: CRYPTO_PURCHASE_COLOR,
  },
];

const options = computed(() =>
  props.withCrypto ? OPTIONS : OPTIONS.filter((option) => option.type !== 'crypto'),
);

function pick(type: ReviewType) {
  emit('update:modelValue', type);
  emit('update:open', false);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Тип операции"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <div class="-mx-2">
      <button
        v-for="option in options"
        :key="option.type"
        type="button"
        class="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary"
        :data-testid="`type-option-${option.type}`"
        :aria-pressed="option.type === modelValue"
        :class="
          option.type === modelValue
            ? 'bg-primary/10'
            : 'hover:bg-surface-light dark:hover:bg-surface-dark'
        "
        @click="pick(option.type)"
      >
        <IconBadge :icon="option.icon" :color="option.color" />
        <span
          class="flex-1 text-sm font-medium"
          :class="
            option.type === modelValue
              ? 'text-primary'
              : 'text-text-primary-light dark:text-text-primary-dark'
          "
        >
          {{ option.label }}
        </span>
        <UIcon v-if="option.type === modelValue" name="check" size="sm" class="text-primary" />
      </button>
    </div>
  </UOverlay>
</template>
