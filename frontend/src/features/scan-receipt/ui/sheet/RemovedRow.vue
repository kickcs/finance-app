<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string }>();
const emit = defineEmits<{ restore: [] }>();

const title = computed(() => props.name.trim() || 'Позиция');
</script>

<template>
  <div
    data-testid="removed-row"
    class="flex h-11 items-center gap-2 border-b border-dashed border-border-light bg-surface-light/60 pl-4 pr-1 text-body-sm text-text-secondary-light dark:border-border-dark dark:bg-surface-dark/40 dark:text-text-secondary-dark"
  >
    <span class="min-w-0 truncate">Удалено: {{ title }}</span>
    <button
      type="button"
      :aria-label="`Вернуть: ${title}`"
      class="ml-auto h-11 shrink-0 rounded-lg px-3 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary dark:text-primary-hover"
      @click="emit('restore')"
    >
      Вернуть
    </button>
  </div>
</template>
