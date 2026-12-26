<script setup lang="ts">
import { formatCurrency } from '@/shared/lib/format/currency';
import type { ParticipantSummaryItem } from '../../model/types';

defineProps<{
  items: ParticipantSummaryItem[];
  currency: string;
}>();
</script>

<template>
  <ul v-if="items.length > 0">
    <li
      v-for="item in items"
      :key="item.id"
      class="flex items-baseline justify-between gap-3 py-0.5"
    >
      <span class="min-w-0 text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
        <span class="block truncate">{{ item.name }}</span>
        <span v-if="item.sharedWith > 1" class="block font-mono text-caption tabular-nums">
          1/{{ item.sharedWith }} от
          {{ formatCurrency(item.lineTotal, currency, { showSymbol: false }) }}
        </span>
      </span>
      <span
        class="shrink-0 font-mono text-body-sm tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ formatCurrency(item.share, currency, { showSymbol: false }) }}
      </span>
    </li>
  </ul>
  <p v-else class="text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
    Позиций нет
  </p>
</template>
