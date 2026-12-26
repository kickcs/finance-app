<script setup lang="ts">
import { formatCurrency } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import DockNotice from './DockNotice.vue';

defineProps<{
  /** Позиции со сборами: то, что сверяем с итогом, напечатанным в чеке. */
  totalAmount: number;
  ocrTotalAmount: number | null;
  totalMismatch: { diff: number } | null;
  currency: string;
}>();

const emit = defineEmits<{
  addDiffAsItem: [];
  dismissMismatch: [];
}>();

const ACTION =
  'h-11 rounded-md font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
</script>

<template>
  <DockNotice v-if="totalMismatch && ocrTotalAmount" data-testid="total-mismatch">
    Позиции дают {{ formatCurrency(totalAmount, currency) }}, а в чеке итог
    {{ formatCurrency(ocrTotalAmount, currency) }}. Разница
    {{ formatCurrency(Math.abs(totalMismatch.diff), currency) }}.
    <div class="-mb-2 flex items-center gap-5">
      <button
        v-if="totalMismatch.diff > 0"
        type="button"
        :class="ACTION"
        @click="emit('addDiffAsItem')"
      >
        Добавить разницу строкой
      </button>
      <button
        type="button"
        :class="cn(ACTION, 'text-text-secondary-light dark:text-text-secondary-dark')"
        @click="emit('dismissMismatch')"
      >
        Скрыть
      </button>
    </div>
  </DockNotice>
</template>
