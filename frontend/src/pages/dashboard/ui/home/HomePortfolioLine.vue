<script setup lang="ts">
import { computed } from 'vue';
import { portfolioTotal, useCryptoPortfolio } from '@/entities/crypto';
import { MASKED_AMOUNT, formatMasked, formatPercentDelta } from '@/shared/lib/format/currency';
import HomeLine from './HomeLine.vue';

const props = defineProps<{
  userId: string | null;
  hidden: boolean;
}>();

defineEmits<{ open: [] }>();

const { portfolio } = useCryptoPortfolio(() => props.userId);

const amount = computed(() => {
  if (!portfolio.value) return props.hidden ? MASKED_AMOUNT : '…';
  const total = portfolioTotal(portfolio.value);
  return formatMasked(total.amount, total.currency, props.hidden);
});

const profit = computed(() => {
  const percent = portfolio.value?.unrealized_profit_percent;
  if (props.hidden || percent === null || percent === undefined || percent === 0) return null;
  return formatPercentDelta(percent, true);
});
</script>

<template>
  <HomeLine
    data-testid="home-portfolio-line"
    name="Портфель"
    :meta="profit"
    :amount="amount"
    stripe-class="border-primary/40"
    @click="$emit('open')"
  />
</template>
