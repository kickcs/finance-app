<script setup lang="ts">
import { computed } from 'vue';
import { useCountUp } from '@/shared/lib/hooks/useCountUp';
import { cn } from '@/shared/lib/utils';
import { paidByCaption, personName } from '../../model/personName';
import { countItems, plainAmount } from '../../model/receiptText';
import { dependentsOf } from '../../model/splitView';
import type { ParticipantSummary } from '../../model/types';
import { FOCUS_RING, INK, MUTED, PRESS } from '../styles';

const props = defineProps<{
  person: ParticipantSummary;
  summaries: ParticipantSummary[];
  currency: string;
  active: boolean;
}>();

const emit = defineEmits<{ select: [] }>();

const { total } = useCountUp({ total: () => props.person.total }, { duration: 380 });

const caption = computed(() => {
  const { id, paidById, itemCount } = props.person;
  const payer = props.summaries.find((person) => person.id === paidById);
  if (payer) return paidByCaption(payer);
  const dependents = dependentsOf(id, props.summaries).length;
  if (dependents > 0) return `за себя и ещё ${dependents}`;
  return itemCount > 0 ? countItems(itemCount) : 'пока ничего';
});
</script>

<template>
  <button
    type="button"
    data-testid="person-chip"
    :aria-pressed="active"
    :class="
      cn(
        'min-h-[3.875rem] rounded-xl py-1 pl-2.5 pr-1.5 text-left',
        person.paidById && 'ml-2.5',
        PRESS,
        FOCUS_RING,
      )
    "
    :style="
      active
        ? { backgroundColor: `color-mix(in srgb, ${person.color} 22%, transparent)` }
        : undefined
    "
    @click="emit('select')"
  >
    <span :class="cn('block break-words text-sm leading-tight', active ? INK : MUTED)">
      <span
        class="mr-1 inline-block size-2 rounded-full align-[1px]"
        :style="{ backgroundColor: person.color }"
        aria-hidden="true"
      />
      {{ personName(person) }}
    </span>
    <b :class="cn('block truncate text-base font-semibold leading-snug tabular-nums', INK)">
      {{ plainAmount(total, currency) }}
    </b>
    <small
      :class="
        cn('block text-xs leading-snug', !person.paidById && 'truncate', active ? INK : MUTED)
      "
    >
      {{ caption }}
    </small>
  </button>
</template>
