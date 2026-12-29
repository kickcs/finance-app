<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';

/** Галочка цвета человека. Состояние объявляет сама строка, это только картинка. */
defineProps<{ on: boolean; color?: string }>();
</script>

<template>
  <span
    aria-hidden="true"
    :class="
      cn(
        'tick flex size-5.5 shrink-0 items-center justify-center rounded-full border-[1.5px] text-white',
        !on && 'border-text-tertiary-light/60 dark:border-text-tertiary-dark/60',
      )
    "
    :style="
      on
        ? {
            backgroundColor: color ?? 'var(--color-primary)',
            borderColor: color ?? 'var(--color-primary)',
          }
        : undefined
    "
  >
    <UIcon v-if="on" name="check" size="xs" class="tick-icon" />
  </span>
</template>

<style scoped>
.tick {
  transition:
    background-color 140ms ease-out,
    border-color 140ms ease-out;
  transition-delay: var(--tick-delay, 0ms);
}
.tick-icon {
  animation: tick-in 200ms var(--tick-delay, 0ms) cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
}
@keyframes tick-in {
  from {
    transform: scale(0.4);
  }
}
@media (prefers-reduced-motion: reduce) {
  .tick {
    transition: none;
  }
  .tick-icon {
    animation: none;
  }
}
</style>
