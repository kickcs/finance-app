<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { calcChargeAmount } from '../model/calcLineTotal';
import { chargeTitle, plainAmount } from '../model/receiptText';
import type { ReceiptCharge } from '../model/types';
import { LINE, MUTED } from './styles';

/** Из чего сложился итог. Без сборов он равен сумме позиций, и показывать нечего. */
const props = defineProps<{ charges: ReceiptCharge[]; subtotal: number; currency: string }>();

const lines = computed(() =>
  props.charges
    .filter((charge) => charge.enabled)
    .map((charge) => ({
      id: charge.id,
      title: chargeTitle(charge),
      amount: calcChargeAmount(props.subtotal, charge, props.currency),
    })),
);
</script>

<template>
  <dl
    v-if="lines.length > 0"
    data-testid="sheet-totals"
    :class="cn('border-t py-2 text-sm leading-6 tabular-nums', LINE, MUTED)"
  >
    <div class="flex justify-between gap-3">
      <dt>Позиции</dt>
      <dd>{{ plainAmount(subtotal, currency) }}</dd>
    </div>
    <div v-for="line in lines" :key="line.id" class="flex justify-between gap-3">
      <dt class="min-w-0 break-words">{{ line.title }}</dt>
      <dd>+{{ plainAmount(line.amount, currency) }}</dd>
    </div>
  </dl>
</template>
