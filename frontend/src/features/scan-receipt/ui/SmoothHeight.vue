<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { useMotion } from './motion';

/** Блок, который меняет высоту вслед за содержимым: кнопка под ним стоит на месте. */
const outer = useTemplateRef<HTMLElement>('outer');
const inner = useTemplateRef<HTMLElement>('inner');

const { animateHeight } = useMotion();

let settled: number | null = null;
let animation: Animation | undefined;

useResizeObserver(inner, () => {
  if (!outer.value || !inner.value) return;
  const next = inner.value.offsetHeight;
  const from = animation?.playState === 'running' ? outer.value.offsetHeight : settled;
  settled = next;
  if (from === null || from === next) return;
  animation?.cancel();
  animation = animateHeight(outer.value, from, next);
});
</script>

<template>
  <div ref="outer" class="min-h-0">
    <div ref="inner" class="flow-root"><slot /></div>
  </div>
</template>
