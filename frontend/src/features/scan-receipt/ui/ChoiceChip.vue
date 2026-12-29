<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { CHIP, CHIP_OFF, CHIP_ON } from './styles';

/** Вариант выбора; цветная точка — счёт. */
defineProps<{ selected: boolean; color?: string }>();
</script>

<template>
  <button
    type="button"
    :aria-pressed="selected"
    :class="cn('flex items-center gap-2', CHIP, selected ? CHIP_ON : CHIP_OFF)"
  >
    <span
      v-if="color"
      :class="cn('size-2.5 shrink-0 rounded-full', selected && 'ring-2 ring-white')"
      :style="{ backgroundColor: color }"
      aria-hidden="true"
    />
    <slot />
  </button>
</template>
