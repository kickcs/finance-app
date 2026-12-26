<script setup lang="ts">
import { computed } from 'vue';
import { formatCurrency } from '@/shared/lib/format/currency';
import type { ParticipantSummary } from '../../model/types';
import PersonItems from './PersonItems.vue';

const props = defineProps<{
  person: ParticipantSummary;
  summaries: ParticipantSummary[];
  currency: string;
}>();

/** Те, за кого этот человек платит: их суммы уже входят в его итог. */
const dependents = computed(() => props.summaries.filter((p) => p.paidById === props.person.id));
</script>

<template>
  <section
    :aria-label="`Позиции: ${person.name}`"
    data-testid="person-details"
    class="rounded-xl bg-surface-light px-3.5 py-2.5 dark:bg-surface-dark"
  >
    <PersonItems :items="person.items" :currency="currency" />
    <p
      v-if="person.paidByName"
      class="mt-1.5 text-caption text-text-secondary-light dark:text-text-secondary-dark"
    >
      Платит {{ person.paidByName }}
    </p>

    <div
      v-for="dependent in dependents"
      :key="dependent.id"
      class="mt-2 border-l-2 pl-3"
      :style="{ borderColor: dependent.color }"
    >
      <p
        class="flex items-baseline justify-between gap-3 text-body-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
      >
        <span class="min-w-0 truncate">Платит за {{ dependent.name }}</span>
        <span class="shrink-0 font-mono tabular-nums">
          {{ formatCurrency(dependent.total, currency, { showSymbol: false }) }}
        </span>
      </p>
      <PersonItems :items="dependent.items" :currency="currency" />
    </div>
  </section>
</template>
