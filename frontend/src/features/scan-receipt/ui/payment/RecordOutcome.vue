<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { countDebts, plainAmount } from '../../model/receiptText';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import { MUTED, WARNING } from '../styles';

/** Что появится в приложении после записи. */
const props = defineProps<{ wizard: ReceiptWizard }>();

const { payer, myShareTotal, debtors, formData, currency } = props.wizard;

const isShareEmpty = computed(() => !!payer.value && myShareTotal.value <= 0);

const outcome = computed(() => {
  if (isShareEmpty.value) return 'Запишем ваш долг, когда отметите свои позиции';
  if (payer.value) return `Запишем только ваш долг: ${payer.value.name}`;
  if (!formData.value.createDebts || debtors.value.length === 0) {
    return 'Запишем только трату, без долгов';
  }
  const total = debtors.value.reduce((sum, person) => sum + person.total, 0);
  return `Запишем трату и ${countDebts(debtors.value.length)} на ${plainAmount(total, currency.value)}`;
});
</script>

<template>
  <p
    data-testid="record-outcome"
    :class="cn('pb-1.5 pt-2 text-body-sm tabular-nums', isShareEmpty ? WARNING : MUTED)"
  >
    {{ outcome }}
  </p>
</template>
