<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { MUTED } from '../styles';

/** Строка разбивки: что и на сколько. */
defineProps<{ title: string; amount: string; fraction?: string; note?: string }>();
</script>

<template>
  <p class="flex justify-between gap-2">
    <span class="min-w-0 break-words">
      {{ title }}
      <span v-if="fraction" :class="cn('whitespace-nowrap', MUTED)">{{ fraction }}</span>
      <small v-if="note" :class="cn('block text-xs leading-4', MUTED)">{{ note }}</small>
    </span>
    <span class="shrink-0 tabular-nums">{{ amount }}</span>
  </p>
</template>
