<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { plainAmount } from '../../model/receiptText';
import type { TotalMismatch } from '../../model/useItemsStep';
import ReceiptNotice from '../ReceiptNotice.vue';
import { LINK, MUTED } from '../styles';

/** Позиции не сошлись с итогом, напечатанным в чеке. */
const props = defineProps<{
  mismatch: TotalMismatch;
  ocrTotalAmount: number;
  currency: string;
}>();

const emit = defineEmits<{ addDiff: []; dismiss: [] }>();

const canAddDiff = computed(() => props.mismatch.diff > 0 && !props.mismatch.coveredByGap);

const message = computed(() => {
  const { itemsTotal, diff, coveredByGap } = props.mismatch;
  const money = (value: number) => plainAmount(value, props.currency);
  const sums = `По позициям ${money(itemsTotal)}, в чеке ${money(props.ocrTotalAmount)}.`;
  const gap = money(Math.abs(diff));
  if (coveredByGap) {
    return `${sums} Разницу ${gap} записали в сбор. Проверьте, все ли позиции на месте.`;
  }
  return `${sums} ${diff > 0 ? 'Не хватает' : 'Лишние'} ${gap}.`;
});
</script>

<template>
  <ReceiptNotice data-testid="total-mismatch">
    {{ message }}
    <div class="-mb-2.5 flex gap-5">
      <button v-if="canAddDiff" type="button" :class="LINK" @click="emit('addDiff')">
        Добавить строкой
      </button>
      <button type="button" :class="cn(LINK, 'font-medium', MUTED)" @click="emit('dismiss')">
        Скрыть
      </button>
    </div>
  </ReceiptNotice>
</template>
