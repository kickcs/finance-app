<script setup lang="ts">
import { computed } from 'vue';
import { UButton, UIcon, UProgressBar } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { pluralize } from '@/shared/lib/format/pluralize';
import type { LastParty } from '../../model/useLastParty';

const props = defineProps<{
  participantCount: number;
  itemCount: number;
  unassignedCount: number;
  hasMe: boolean;
  lastParty: LastParty | null;
}>();

const emit = defineEmits<{
  manage: [];
  restoreLastParty: [];
  assignAll: [];
  assignRestToMe: [];
}>();

/** Фильтр листа «Без участника». */
const unassignedOnly = defineModel<boolean>('unassignedOnly', { required: true });

const assignedCount = computed(() => props.itemCount - props.unassignedCount);
const progress = computed(() =>
  props.itemCount > 0 ? Math.round((assignedCount.value / props.itemCount) * 100) : 0,
);

const lastPartyLabel = computed(() => {
  const members = props.lastParty?.members ?? [];
  if (members.length === 0) return null;
  const names = members.map((m) => (m.isMe ? 'Вы' : m.name));
  const shown = names.slice(0, 3).join(', ');
  const rest = names.length - 3;
  return rest > 0 ? `${shown} +${rest}` : shown;
});

const CHIP =
  'flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-body-sm font-semibold transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const CHIP_PLAIN =
  'bg-surface-light text-text-primary-light dark:bg-surface-dark dark:text-text-primary-dark';
</script>

<template>
  <!-- Участников ещё нет -->
  <div v-if="participantCount === 0" class="space-y-3 pt-1">
    <div>
      <h3 class="text-body font-semibold text-text-primary-light dark:text-text-primary-dark">
        Кто участвовал?
      </h3>
      <p class="text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
        Добавьте людей и раздайте им позиции касанием.
      </p>
    </div>
    <button
      v-if="lastPartyLabel"
      type="button"
      class="flex min-h-13 w-full items-center gap-3 rounded-xl bg-surface-light px-3.5 py-2 text-left transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-surface-dark"
      @click="emit('restoreLastParty')"
    >
      <UIcon name="history" size="sm" class="shrink-0 text-primary dark:text-primary-hover" />
      <span class="min-w-0 flex-1">
        <span
          class="block text-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
        >
          Как в прошлый раз
        </span>
        <span
          class="block truncate text-caption text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ lastPartyLabel }}
        </span>
      </span>
    </button>
    <UButton
      :variant="lastPartyLabel ? 'secondary' : 'primary'"
      size="lg"
      full-width
      @click="emit('manage')"
    >
      <UIcon name="group_add" size="sm" />
      Добавить участников
    </UButton>
  </div>

  <div v-else class="space-y-3">
    <div class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5">
      <button
        v-if="participantCount > 1"
        type="button"
        :class="cn(CHIP, CHIP_PLAIN)"
        @click="emit('assignAll')"
      >
        <UIcon name="done_all" size="xs" />
        Поровну на всех
      </button>
      <button
        v-if="hasMe && unassignedCount > 0"
        type="button"
        :class="cn(CHIP, CHIP_PLAIN)"
        @click="emit('assignRestToMe')"
      >
        <UIcon name="person" size="xs" />
        Остальное на меня
      </button>
    </div>

    <!-- Пока ничего не отмечено, объясняем кисть -->
    <p
      v-if="assignedCount === 0"
      class="text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
      data-testid="brush-hint"
    >
      Выберите человека и касайтесь его позиций на листе.
    </p>

    <div class="flex min-h-11 items-center gap-3">
      <div class="min-w-0 flex-1 space-y-1.5">
        <p
          class="text-caption tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
          data-testid="assign-progress"
        >
          Назначено {{ assignedCount }} из {{ itemCount }}
        </p>
        <UProgressBar
          :value="progress"
          size="xs"
          :color="progress === 100 ? 'success' : 'primary'"
          :aria-label="`Назначено ${assignedCount} из ${itemCount}`"
        />
      </div>
      <button
        v-if="unassignedCount > 0"
        type="button"
        :aria-pressed="unassignedOnly"
        :aria-label="`${unassignedCount} ${pluralize(unassignedCount, 'позиция', 'позиции', 'позиций')} без участника, показать только их`"
        :class="cn(CHIP, unassignedOnly ? 'bg-warning text-white' : 'bg-warning/15 text-warning')"
        @click="unassignedOnly = !unassignedOnly"
      >
        <UIcon :name="unassignedOnly ? 'filter_list' : 'warning'" size="xs" />
        Без участника: {{ unassignedCount }}
      </button>
      <span v-else class="flex items-center gap-1.5 text-body-sm font-semibold text-success">
        <UIcon name="check" size="xs" />
        Всё роздано
      </span>
    </div>
  </div>
</template>
