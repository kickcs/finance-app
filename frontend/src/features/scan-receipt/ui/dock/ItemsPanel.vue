<script setup lang="ts">
import { computed } from 'vue';
import { formatCurrency } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import { GAP_CHARGE_LABEL, type TotalMismatch } from '../../model/useItemsStep';
import DockNotice from './DockNotice.vue';

const props = defineProps<{
  ocrTotalAmount: number | null;
  totalMismatch: TotalMismatch | null;
  currency: string;
}>();

const emit = defineEmits<{
  addDiffAsItem: [];
  dismissMismatch: [];
}>();

const message = computed(() => {
  if (!props.totalMismatch) return '';
  const { itemsTotal, diff, coveredByGap } = props.totalMismatch;
  const money = (value: number) => formatCurrency(value, props.currency);
  const sums = `Позиции дают ${money(itemsTotal)}, а в чеке итог ${money(props.ocrTotalAmount ?? 0)}.`;
  const gap = `Разница ${money(Math.abs(diff))}`;
  return coveredByGap
    ? `${sums} ${gap} уже в строке «${GAP_CHARGE_LABEL}». Проверьте, все ли позиции распознаны.`
    : `${sums} ${gap}.`;
});

const ACTION =
  'h-11 rounded-md font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
</script>

<template>
  <DockNotice v-if="totalMismatch && ocrTotalAmount" data-testid="total-mismatch">
    {{ message }}
    <div class="-mb-2 flex items-center gap-5">
      <button
        v-if="totalMismatch.diff > 0 && !totalMismatch.coveredByGap"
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
