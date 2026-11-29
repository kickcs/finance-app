<script setup lang="ts">
import { computed } from 'vue';
import { formatQuantityParts } from '@/shared/lib/format/currency';

const props = defineProps<{
  amount: number;
  currency: string;
}>();

// У криптовалюты всегда 8 знаков: приглушённые нули держат разряды и не спорят со значимыми.
// В шаблоне части — отдельными элементами, иначе между ними встанет пробел.
const parts = computed(() => formatQuantityParts(props.amount, props.currency));
</script>

<template>
  <span class="tabular-nums whitespace-nowrap">
    <span v-text="parts.value" />
    <span
      v-if="parts.trailingZeros"
      data-testid="trailing-zeros"
      class="text-text-tertiary-light dark:text-text-tertiary-dark font-normal"
      v-text="parts.trailingZeros"
    />
    <span v-if="parts.symbol">&nbsp;{{ parts.symbol }}</span>
  </span>
</template>
