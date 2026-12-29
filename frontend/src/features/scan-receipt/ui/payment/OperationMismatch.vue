<script setup lang="ts">
import { computed } from 'vue';
import { plainAmount } from '../../model/receiptText';
import ReceiptNotice from '../ReceiptNotice.vue';

/** Итог чека не совпал с операцией из импорта: предупреждаем, но записать не мешаем. */
const props = defineProps<{
  totalAmount: number;
  /** Сумма операции из импорта. */
  expectedAmount: number | null;
  currency: string;
}>();

/** Копейки и курс дают небольшую разницу, она не ошибка. */
const TOLERANCE = 0.01;

const message = computed(() => {
  const expected = props.expectedAmount;
  if (!expected || Math.abs(props.totalAmount - expected) / expected <= TOLERANCE) return null;
  const money = (value: number) => plainAmount(value, props.currency);
  return `Итог ${money(props.totalAmount)}, а с карты списали ${money(expected)}.`;
});
</script>

<template>
  <ReceiptNotice v-if="message" class="mb-2.5">{{ message }}</ReceiptNotice>
</template>
