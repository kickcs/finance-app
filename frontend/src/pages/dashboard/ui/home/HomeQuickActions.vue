<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { formatNumberWithSpaces } from '@/shared/lib/format/currency';
import { quickActionBadgeStyle } from '@/shared/lib/utils/quickActionStyle';
import { cn } from '@/shared/lib/utils';
import { useDashboardContext } from '../../model/dashboardContext';
import { useQuickActionTiles } from '../../model/useQuickActionTiles';

const {
  quickActionsHidden,
  quickActionsLoading,
  quickActionsHintDismissed,
  dismissQuickActionsHint,
  handleQuickActionLongPress,
  nav,
} = useDashboardContext();
const { resolvedSlots, hasConfiguredActions, onTouchStart, onClick, stopLongPress } =
  useQuickActionTiles();

// Четыре круга на ширину экрана, остальные уезжают вбок.
const SLOT_WIDTH = 'w-[calc((100%-1.5rem)/4)]';
</script>

<template>
  <section v-if="!quickActionsHidden" aria-label="Быстрые траты">
    <div v-if="quickActionsLoading" class="flex gap-2" aria-hidden="true">
      <div
        v-for="i in 4"
        :key="i"
        :class="cn(SLOT_WIDTH, 'shrink-0 flex flex-col items-center gap-2')"
      >
        <Skeleton class="size-14 rounded-full" />
        <Skeleton class="h-3 w-12 rounded" />
      </div>
    </div>

    <button
      v-else-if="!hasConfiguredActions"
      type="button"
      class="w-full flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl border border-dashed border-border-light dark:border-border-dark text-text-tertiary-light dark:text-text-tertiary-dark hover:text-primary hover:border-primary/40 transition-colors"
      @click="onClick(null)"
    >
      <UIcon name="bolt" size="sm" />
      <span class="text-body-sm font-medium">Настроить быстрые действия</span>
    </button>

    <div v-else class="flex gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory">
      <button
        v-for="({ action, cat }, index) in resolvedSlots"
        :key="action?.id ?? `empty-${index}`"
        type="button"
        :aria-label="
          action
            ? `Добавить расход: ${action.label}`
            : `Настроить быстрое действие, слот ${index + 1}`
        "
        :class="
          cn(
            SLOT_WIDTH,
            'group shrink-0 snap-start flex flex-col items-center gap-1.5 select-none rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          )
        "
        @click="onClick(action)"
        @contextmenu.prevent="handleQuickActionLongPress(action)"
        @touchstart.passive="onTouchStart(action)"
        @touchend.passive="stopLongPress()"
        @touchmove.passive="stopLongPress()"
      >
        <span
          v-if="action"
          class="size-14 rounded-full flex items-center justify-center transition-transform duration-150 group-active:scale-95"
          :style="quickActionBadgeStyle(cat.color)"
        >
          <UIcon :name="cat.icon" size="lg" />
        </span>
        <span
          v-else
          class="size-14 rounded-full flex items-center justify-center border border-dashed border-border-light dark:border-border-dark text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          <UIcon name="add" size="md" />
        </span>

        <span
          class="w-full truncate text-center text-caption font-medium leading-tight text-text-primary-light dark:text-text-primary-dark"
        >
          {{ action ? action.label : 'Добавить' }}
        </span>
        <span
          v-if="action?.amount != null"
          class="-mt-1 text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ formatNumberWithSpaces(action.amount) }}
        </span>
      </button>
    </div>

    <div
      v-if="!quickActionsLoading && !quickActionsHintDismissed && hasConfiguredActions"
      class="mt-3 flex items-start gap-2"
    >
      <p class="text-caption-xs leading-snug text-text-tertiary-light dark:text-text-tertiary-dark">
        Удерживайте, чтобы изменить. Настроить или скрыть — в
        <button type="button" class="underline text-primary" @click="nav.toQuickActionsSettings">
          Профиль → Быстрые действия
        </button>
      </p>
      <button
        type="button"
        aria-label="Закрыть подсказку"
        class="shrink-0 p-0.5 rounded text-text-tertiary-light dark:text-text-tertiary-dark"
        @click="dismissQuickActionsHint"
      >
        <UIcon name="close" size="xs" />
      </button>
    </div>
  </section>
</template>
