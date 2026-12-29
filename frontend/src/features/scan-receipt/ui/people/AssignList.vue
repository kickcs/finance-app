<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import { cn } from '@/shared/lib/utils';
import { ALL_PARTICIPANTS_ID } from '../../model/constants';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import { LINE, LINK, MUTED } from '../styles';
import AssignRow from './AssignRow.vue';

/** «Кто»: позиции, которые отмечают выбранному человеку. */
const props = defineProps<{
  wizard: ReceiptWizard;
  brushId: string | null;
  unassignedOnly: boolean;
}>();

const { items, participants, unassignedCount, currency } = props.wizard;

const isAllBrush = computed(() => props.brushId === ALL_PARTICIPANTS_ID);
const brushColor = computed(() => participants.value.find((p) => p.id === props.brushId)?.color);
const canAssignAll = computed(() => participants.value.length > 1);

const rows = computed(() =>
  items.value
    .filter((item) => !props.unassignedOnly || item.assignedParticipantIds.length === 0)
    .map((item) => {
      const people = participants.value.filter((p) => item.assignedParticipantIds.includes(p.id));
      const isForAll = people.length === participants.value.length;
      return {
        item,
        people,
        isForAll,
        marked: isAllBrush.value ? isForAll : people.some((p) => p.id === props.brushId),
        total: props.wizard.getItemWithChargesTotal(item),
      };
    }),
);

const itemCount = computed(() => items.value.length);
const progressText = computed(() =>
  unassignedCount.value > 0
    ? `${itemCount.value - unassignedCount.value} из ${itemCount.value}`
    : 'Всё отмечено',
);

// «Поровну всем» меняет сразу много строк: галочки ставятся волной, а не разом
const WAVE_STEP_MS = 20;
const WAVE_MAX_MS = 240;
const isWave = ref(false);
const { start: endWave } = useTimeoutFn(() => (isWave.value = false), 600, { immediate: false });
watch(
  () => items.value.map((item) => item.assignedParticipantIds.join()),
  (next, previous) => {
    if (next.filter((ids, index) => ids !== previous[index]).length < 2) return;
    isWave.value = true;
    endWave();
  },
);

function toggle(itemId: string, personId: string | null) {
  if (personId) props.wizard.toggleItemParticipant(itemId, personId);
}
</script>

<template>
  <div>
    <div
      :class="
        cn(
          'sticky top-0 z-10 flex min-h-11 items-center justify-between gap-2 border-b bg-background-light text-body-sm dark:bg-background-dark',
          LINE,
          MUTED,
        )
      "
    >
      <span
        :key="unassignedCount > 0 ? 'left' : 'done'"
        data-testid="assign-progress"
        :class="
          cn('progress-text tabular-nums', unassignedCount === 0 && 'font-semibold text-success')
        "
      >
        {{ progressText }}
      </span>
      <button
        v-if="canAssignAll"
        type="button"
        :class="cn(LINK, 'whitespace-nowrap')"
        @click="wizard.assignAllToEveryone"
      >
        Поровну всем
      </button>
    </div>

    <p
      v-if="unassignedCount === itemCount"
      :class="cn('border-b py-2.5 text-body-sm', LINE, MUTED)"
      data-testid="brush-hint"
    >
      {{
        isAllBrush
          ? 'Отмеченная позиция поделится на всех.'
          : 'Выберите человека и отметьте его позиции.'
      }}
    </p>

    <TransitionGroup tag="ul" name="rows" class="relative">
      <li
        v-for="(row, index) in rows"
        :key="row.item.id"
        :data-row-id="row.item.id"
        :class="cn(index > 0 && 'border-t', LINE)"
        :style="
          isWave
            ? { '--tick-delay': `${Math.min(index * WAVE_STEP_MS, WAVE_MAX_MS)}ms` }
            : undefined
        "
      >
        <AssignRow
          :item="row.item"
          :people="row.people"
          :total="row.total"
          :currency="currency"
          :marked="row.marked"
          :mark-color="brushColor"
          :can-assign-all="canAssignAll"
          :is-for-all="row.isForAll"
          @mark="toggle(row.item.id, brushId)"
          @toggle-all="toggle(row.item.id, ALL_PARTICIPANTS_ID)"
        />
      </li>
    </TransitionGroup>
  </div>
</template>

<style scoped src="../rowMotion.css"></style>

<style scoped>
.progress-text {
  animation: progress-text-in 200ms ease-out;
}
@keyframes progress-text-in {
  from {
    opacity: 0;
    transform: translateY(5px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .progress-text {
    animation: none;
  }
}
</style>
