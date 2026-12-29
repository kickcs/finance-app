<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { ALL_PARTICIPANTS_ID } from '../../model/constants';
import { orderByPayer } from '../../model/splitView';
import type { ParticipantSummary } from '../../model/types';
import { FOCUS_RING, INK, PRESS, SURFACE } from '../styles';
import PersonButton from './PersonButton.vue';

/** Кому отмечают позиции: выбранный человек работает кистью. */
const props = defineProps<{
  summaries: ParticipantSummary[];
  brushId: string | null;
  currency: string;
}>();

const emit = defineEmits<{ select: [id: string]; manage: [] }>();

const people = computed(() => orderByPayer(props.summaries));
const isForAll = computed(() => props.brushId === ALL_PARTICIPANTS_ID);
</script>

<template>
  <div role="group" aria-label="Кому отмечать" class="flex flex-col">
    <button
      v-if="people.length > 1"
      type="button"
      data-testid="brush-all"
      :aria-pressed="isForAll"
      :class="
        cn(
          'min-h-[2.875rem] rounded-xl pl-2.5 pr-1.5 text-left text-sm font-medium',
          PRESS,
          FOCUS_RING,
          INK,
          isForAll && 'bg-primary/20',
        )
      "
      @click="emit('select', ALL_PARTICIPANTS_ID)"
    >
      Все сразу
    </button>

    <PersonButton
      v-for="person in people"
      :key="person.id"
      :person="person"
      :summaries="summaries"
      :currency="currency"
      :active="brushId === person.id"
      @select="emit('select', person.id)"
    />

    <div class="manage sticky bottom-0 mt-auto pb-2 pt-1.5">
      <button
        type="button"
        aria-label="Участники чека"
        :class="
          cn(
            'flex min-h-11 w-full items-center gap-1.5 rounded-xl px-2 text-body-sm font-semibold',
            SURFACE,
            INK,
            PRESS,
            FOCUS_RING,
          )
        "
        @click="emit('manage')"
      >
        <UIcon name="person_add" size="xs" class="shrink-0" />
        Участники
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Фон колонки: на телефоне страница, на компьютере боковая панель */
.manage {
  background: inherit;
}
</style>
