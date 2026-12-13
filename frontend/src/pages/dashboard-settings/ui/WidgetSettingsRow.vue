<script setup lang="ts">
import { computed } from 'vue';
import type { WidgetId } from '@/shared/api/database.types';
import { UIcon, UToggle } from '@/shared/ui';
import { WIDGET_LABELS, WIDGET_ICONS } from '../model/constants';

const props = defineProps<{
  id: WidgetId;
  visible: boolean;
  /** Своё название вместо общего, например на телефоне. */
  label?: string;
  /** Ручка перетаскивания: на телефоне порядок фиксированный, её нет. */
  draggable?: boolean;
  last?: boolean;
}>();

defineEmits<{ toggle: [] }>();

const name = computed(() => props.label ?? WIDGET_LABELS[props.id]);
</script>

<template>
  <div
    :data-testid="`widget-item-${id}`"
    class="flex items-center gap-3 p-4 bg-card-light dark:bg-card-dark transition-colors duration-200"
    :class="{ 'border-b border-border-light dark:border-border-dark': !last }"
  >
    <div
      v-if="draggable"
      class="drag-handle cursor-grab active:cursor-grabbing touch-none px-1 -ml-1 py-2"
    >
      <UIcon
        name="drag_indicator"
        size="sm"
        class="text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </div>

    <div class="w-8 h-8 shrink-0 rounded-[10px] bg-primary/10 flex items-center justify-center">
      <UIcon :name="WIDGET_ICONS[id]" size="sm" class="text-primary" />
    </div>

    <span class="flex-1 text-body font-medium text-text-primary-light dark:text-text-primary-dark">
      {{ name }}
    </span>

    <UToggle
      :model-value="visible"
      :aria-label="`Показывать ${name}`"
      @update:model-value="$emit('toggle')"
    />
  </div>
</template>
