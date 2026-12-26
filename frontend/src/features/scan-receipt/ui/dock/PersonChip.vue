<script setup lang="ts">
import { InitialAvatar } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useCountUp } from '@/shared/lib/hooks/useCountUp';
import type { ParticipantSummary } from '../../model/types';

const props = defineProps<{
  person: ParticipantSummary;
  currency: string;
  active: boolean;
  /** «Оплата»: нажатие раскрывает позиции человека, а не выбирает кисть. */
  expandable: boolean;
}>();

const emit = defineEmits<{ select: [] }>();

const { total } = useCountUp({ total: () => props.person.total }, { duration: 260 });
</script>

<template>
  <button
    type="button"
    data-testid="person-chip"
    :aria-pressed="expandable ? undefined : active"
    :aria-expanded="expandable ? active : undefined"
    class="flex h-13 shrink-0 items-center gap-2 rounded-xl bg-surface-light pl-2 pr-3.5 text-left transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-surface-dark"
    :style="active ? { boxShadow: `inset 0 0 0 2px ${person.color}` } : undefined"
    @click="emit('select')"
  >
    <InitialAvatar :name="person.name" :color="person.color" size="md" />
    <span class="block">
      <span
        class="block max-w-32 truncate text-caption text-text-secondary-light dark:text-text-secondary-dark"
      >
        {{ person.name }}
        <template v-if="person.paidByName">→ {{ person.paidByName }}</template>
      </span>
      <span
        class="block font-mono text-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ formatCurrency(total, currency, { showSymbol: false }) }}
      </span>
    </span>
  </button>
</template>
