<script setup lang="ts">
import { computed } from 'vue';
import { InitialAvatar } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import type { Participant } from '../../model/types';

const props = defineProps<{
  people: Participant[];
  /** Сумма строки вместе с её долей сборов. */
  total: number;
  currency: string;
  canAssignAll: boolean;
  isForAll: boolean;
  itemName: string;
}>();

const emit = defineEmits<{ toggleAll: [] }>();

const MAX_AVATARS = 3;

const shown = computed(() => props.people.slice(0, MAX_AVATARS));
const hiddenCount = computed(() => props.people.length - shown.value.length);

const amount = computed(() => {
  const count = props.people.length;
  const value = count > 1 ? Math.round(props.total / count) : props.total;
  const text = formatCurrency(value, props.currency, { showSymbol: false });
  return count > 1 ? `${text}/чел.` : text;
});

const peopleLabel = computed(() =>
  props.people.length > 0 ? props.people.map((p) => p.name).join(', ') : 'Без участника',
);
</script>

<template>
  <div class="pointer-events-none flex shrink-0 items-center gap-2">
    <button
      v-if="canAssignAll"
      type="button"
      :aria-label="isForAll ? `Снять со всех: ${itemName}` : `Назначить всем: ${itemName}`"
      :aria-pressed="isForAll"
      class="group pointer-events-auto flex h-11 w-11 items-center justify-center focus-visible:outline-none"
      @click="emit('toggleAll')"
    >
      <span
        :class="
          cn(
            'rounded-full px-2.5 py-1 text-caption font-semibold transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-primary',
            isForAll
              ? 'bg-primary text-white'
              : 'bg-surface-light text-text-secondary-light dark:bg-surface-dark dark:text-text-secondary-dark',
          )
        "
      >
        все
      </span>
    </button>

    <div class="flex min-w-[4.5rem] flex-col items-end gap-0.5">
      <div
        class="flex h-6 items-center"
        role="img"
        :aria-label="peopleLabel"
        data-testid="row-people"
      >
        <template v-if="people.length > 0">
          <InitialAvatar
            v-for="person in shown"
            :key="person.id"
            :name="person.name"
            :color="person.color"
            size="xs"
            class="avatar-in -ml-1.5 !h-6 !w-6 ring-2 ring-card-light first:ml-0 dark:ring-card-dark"
          />
          <span
            v-if="hiddenCount > 0"
            class="-ml-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-surface-light px-1 text-caption-sm font-bold text-text-secondary-light ring-2 ring-card-light dark:bg-surface-dark dark:text-text-secondary-dark dark:ring-card-dark"
          >
            +{{ hiddenCount }}
          </span>
        </template>
        <span v-else class="h-5 w-5 rounded-full border-2 border-dashed border-warning/60" />
      </div>
      <span
        class="font-mono text-caption tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
      >
        {{ amount }}
      </span>
    </div>
  </div>
</template>

<style scoped>
/* Аватар прилетает снизу, со стороны панели с людьми */
.avatar-in {
  animation: avatar-in 320ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes avatar-in {
  from {
    opacity: 0;
    transform: translateY(28px) scale(0.4);
  }
}
@media (prefers-reduced-motion: reduce) {
  .avatar-in {
    animation: none;
  }
}
</style>
