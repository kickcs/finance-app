<script setup lang="ts">
import { ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    src: string | null;
    symbol: string;
    size?: number;
  }>(),
  { size: 24 },
);

// Иконки нет или она не загрузилась офлайн — показываем первую букву тикера.
const failed = ref(false);
watch(
  () => props.src,
  () => (failed.value = false),
);
</script>

<template>
  <img
    v-if="src && !failed"
    :src="src"
    alt=""
    loading="lazy"
    decoding="async"
    :width="size"
    :height="size"
    class="shrink-0 rounded-full object-cover"
    @error="failed = true"
  />
  <span
    v-else
    aria-hidden="true"
    class="shrink-0 inline-flex items-center justify-center rounded-full bg-primary/10 text-primary font-bold"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.45)}px` }"
  >
    {{ symbol.charAt(0) }}
  </span>
</template>
