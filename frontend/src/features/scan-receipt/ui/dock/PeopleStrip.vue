<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { ALL_PARTICIPANTS_ID } from '../../model/constants';
import type { SheetMode } from '../../model/sheetModes';
import type { ParticipantSummary } from '../../model/types';
import PersonChip from './PersonChip.vue';

const props = defineProps<{
  summaries: ParticipantSummary[];
  currency: string;
  mode: Exclude<SheetMode, 'items'>;
  /** «Кто» — выбранная кисть, «Оплата» — люди с раскрытыми позициями. */
  activeIds: string[];
}>();

const emit = defineEmits<{
  select: [id: string];
  manage: [];
}>();

// Те, за кого платят, стоят сразу за своим плательщиком
const ordered = computed(() =>
  props.summaries
    .filter((person) => !person.paidById)
    .flatMap((payer) => [payer, ...props.summaries.filter((p) => p.paidById === payer.id)]),
);

const isAllActive = computed(() => props.activeIds.includes(ALL_PARTICIPANTS_ID));
</script>

<template>
  <div
    role="group"
    :aria-label="mode === 'people' ? 'Кому отмечать позиции' : 'Кто сколько'"
    class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5"
  >
    <button
      v-if="mode === 'people' && summaries.length > 1"
      type="button"
      :aria-pressed="isAllActive"
      data-testid="brush-all"
      :class="
        cn(
          'flex h-13 shrink-0 items-center gap-2 rounded-xl bg-surface-light pl-2.5 pr-3.5 text-sm font-semibold text-text-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-surface-dark dark:text-text-primary-dark',
          isAllActive &&
            'shadow-[inset_0_0_0_2px_var(--color-primary)] dark:shadow-[inset_0_0_0_2px_var(--color-primary-hover)]',
        )
      "
      @click="emit('select', ALL_PARTICIPANTS_ID)"
    >
      <UIcon name="group" size="sm" class="text-primary dark:text-primary-hover" />
      На всех
    </button>

    <PersonChip
      v-for="person in ordered"
      :key="person.id"
      :person="person"
      :currency="currency"
      :active="activeIds.includes(person.id)"
      :expandable="mode === 'payment'"
      @select="emit('select', person.id)"
    />

    <button
      v-if="mode === 'people'"
      type="button"
      aria-label="Изменить участников"
      class="flex h-13 w-13 shrink-0 items-center justify-center rounded-xl border border-dashed border-text-tertiary-light/50 text-text-secondary-light transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-text-tertiary-dark dark:text-text-secondary-dark"
      @click="emit('manage')"
    >
      <UIcon name="group_add" size="sm" />
    </button>
  </div>
</template>
