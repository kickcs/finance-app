<script setup lang="ts">
import { computed } from 'vue';
import { UBadge } from '@/shared/ui/badge';
import { formatProfitPercent, formatUsd, profitTone } from '../model/format';

const props = defineProps<{
  usd: number;
  percent?: number | null;
}>();

const VARIANT = { profit: 'success', loss: 'danger', flat: 'neutral' } as const;
// Не `sm`: его `text-caption` tailwind-merge принимает за цвет и выкидывает цвет варианта.
const variant = computed(() => VARIANT[profitTone(props.usd)]);
</script>

<template>
  <UBadge :variant="variant" size="xs" class="tabular-nums" data-testid="profit-badge">
    {{ formatUsd(usd, { sign: true }) }}
    <template v-if="percent !== null && percent !== undefined">
      &nbsp;·&nbsp;{{ formatProfitPercent(percent) }}
    </template>
  </UBadge>
</template>
