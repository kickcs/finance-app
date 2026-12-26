<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';

/**
 * Чип разбора: ответ на вопрос или действие с операцией. Включённый режим подсвечен и
 * показывает крестик сброса. Сам чип 36px, зона касания — 44px.
 */
const props = defineProps<{
  label: string;
  icon?: string;
  tone?: 'default' | 'primary' | 'danger';
  active?: boolean;
  disabled?: boolean;
  /** aria-label крестика сброса; без него крестик не рендерится */
  resetLabel?: string;
}>();

const emit = defineEmits<{
  click: [];
  reset: [];
}>();

const toneClass = computed(() => {
  if (props.active || props.tone === 'primary') {
    return 'border-primary/30 bg-primary-light text-primary dark:text-primary-hover font-medium';
  }
  const surface = 'border-transparent bg-surface-light dark:bg-surface-dark font-medium';
  return props.tone === 'danger'
    ? `${surface} text-danger`
    : `${surface} text-text-primary-light dark:text-text-primary-dark`;
});

const PART_CLASS =
  'relative flex h-full items-center rounded-lg outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-primary after:absolute after:-inset-y-[5px] after:inset-x-0';
</script>

<template>
  <span
    :class="
      cn(
        'inline-flex h-9 max-w-full items-center rounded-lg border text-sm whitespace-nowrap',
        toneClass,
        disabled && 'opacity-50',
      )
    "
  >
    <button
      type="button"
      :disabled="disabled"
      :class="cn(PART_CLASS, 'min-w-0 gap-1.5 px-3')"
      @click="emit('click')"
    >
      <UIcon v-if="icon" :name="icon" size="sm" class="shrink-0" />
      <span class="truncate">{{ label }}</span>
    </button>
    <button
      v-if="active && resetLabel"
      type="button"
      :disabled="disabled"
      :aria-label="resetLabel"
      :class="cn(PART_CLASS, '-ml-2 w-9 shrink-0 justify-center after:-right-2')"
      @click="emit('reset')"
    >
      <UIcon name="close" size="xs" />
    </button>
  </span>
</template>
