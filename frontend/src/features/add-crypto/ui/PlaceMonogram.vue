<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';

/** Кружок места с буквами бренда; без цвета — в цветах интерфейса («Другое место»). */
const props = withDefaults(
  defineProps<{
    monogram: string;
    color?: string | null;
    textColor?: string | null;
    size?: number;
  }>(),
  { color: null, textColor: null, size: 20 },
);

// Две буквы мельче одной, иначе «By» вылезает за кружок.
const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  fontSize: `${Math.round(props.size * (props.monogram.length > 1 ? 0.34 : 0.46))}px`,
  backgroundColor: props.color ?? undefined,
  color: props.textColor ?? undefined,
}));
</script>

<template>
  <!-- Тёмные бренды (OKX, Bybit) в тёмной теме сливаются с карточкой — им нужен контур. -->
  <span
    aria-hidden="true"
    :class="
      cn(
        'inline-grid shrink-0 place-items-center rounded-full font-bold leading-none tracking-tight dark:ring-1 dark:ring-border-dark',
        !color &&
          'bg-surface-light text-text-secondary-light dark:bg-surface-dark dark:text-text-secondary-dark',
      )
    "
    :style="style"
  >
    {{ monogram }}
  </span>
</template>
