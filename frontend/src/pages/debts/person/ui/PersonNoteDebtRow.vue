<script setup lang="ts">
import { computed } from 'vue';
import { getDebtTitle, isDebtOverdue, type Debt } from '@/entities/debt';
import { formatMasked } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';
import { vSharedElement } from '@/shared/lib/view-transition';
import { cn } from '@/shared/lib/utils';

/** Строка долга в «Записке»: остаток справа перетекает в герой экрана долга. */
const props = defineProps<{ debt: Debt }>();
defineEmits<{ open: [] }>();

const hidden = computed(() => props.debt.is_private);
const overdue = computed(() => isDebtOverdue(props.debt));
const money = (amount: number) =>
  formatMasked(amount, props.debt.currency, hidden.value, { showSymbol: false });

const partial = computed(() => props.debt.remaining_amount < props.debt.total_amount);
const dueLabel = computed(() =>
  props.debt.next_payment_date
    ? `${overdue.value ? 'просрочен, ' : ''}до ${formatDate(props.debt.next_payment_date, { format: 'short' })}`
    : null,
);
</script>

<template>
  <button
    type="button"
    :data-testid="`person-debt-${debt.id}`"
    class="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
    @click="$emit('open')"
  >
    <span class="min-w-0 flex-1">
      <span
        class="block truncate text-body-sm font-medium text-text-primary-light dark:text-text-primary-dark"
      >
        {{ getDebtTitle(debt) }}
      </span>
      <span class="block text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ formatDate(debt.created_at, { format: 'short' }) }}
        <template v-if="dueLabel">
          ·
          <span :class="cn(overdue && 'text-danger')">{{ dueLabel }}</span>
        </template>
      </span>
    </span>
    <span class="shrink-0 text-right">
      <span
        v-shared-element="{ id: `debt-${debt.id}`, part: 'amount' }"
        :class="
          cn(
            'block text-body-sm font-semibold tabular-nums',
            debt.debt_type === 'given'
              ? 'text-debt-given-text dark:text-debt-given'
              : 'text-debt-received-text dark:text-debt-received',
          )
        "
      >
        {{ money(debt.remaining_amount) }}
      </span>
      <span
        v-if="partial"
        class="block text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        из {{ money(debt.total_amount) }}
      </span>
    </span>
  </button>
</template>
