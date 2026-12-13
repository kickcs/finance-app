<script setup lang="ts">
import { computed } from 'vue';
import type { BudgetResponse } from '@/entities/budget';
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { formatCurrency } from '@/shared/lib/format/currency';

const props = defineProps<{
  /** Лимит в его собственной валюте — ровно то, что правит шторка; null — бюджет не задан. */
  budget: Pick<BudgetResponse, 'amount' | 'currency'> | null;
}>();

const emit = defineEmits<{
  edit: [];
}>();

const hasBudget = computed(() => !!props.budget && props.budget.amount > 0);
</script>

<template>
  <button
    type="button"
    data-testid="summary-budget-row"
    class="flex w-full min-h-10 items-center gap-2 rounded-lg text-left text-body transition-opacity active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    @click="emit('edit')"
  >
    <span
      :class="
        cn(
          'flex-1 min-w-0 truncate',
          hasBudget
            ? 'text-text-primary-light dark:text-text-primary-dark'
            : 'text-text-secondary-light dark:text-text-secondary-dark',
        )
      "
    >
      Бюджет на месяц
    </span>
    <template v-if="hasBudget && budget">
      <span
        class="shrink-0 font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ formatCurrency(budget.amount, budget.currency) }}
      </span>
      <UIcon
        name="chevron_right"
        size="sm"
        class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </template>
    <span v-else class="shrink-0 text-body-sm font-semibold text-primary">Задать</span>
  </button>
</template>
