<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { itemName } from '../../model/receiptText';
import { LINK, MUTED } from '../styles';

const props = defineProps<{ name: string }>();
const emit = defineEmits<{ restore: [] }>();

const title = computed(() => itemName(props));
</script>

<template>
  <div
    data-testid="removed-row"
    :class="cn('removed-row flex min-h-[2.875rem] items-center gap-3', MUTED)"
  >
    <span class="min-w-0 flex-1 truncate line-through">{{ title }}</span>
    <button type="button" :aria-label="`Вернуть: ${title}`" :class="LINK" @click="emit('restore')">
      Вернуть
    </button>
  </div>
</template>

<style scoped>
.removed-row {
  animation: removed-row-in 200ms ease-out;
}
@keyframes removed-row-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .removed-row {
    animation: none;
  }
}
</style>
