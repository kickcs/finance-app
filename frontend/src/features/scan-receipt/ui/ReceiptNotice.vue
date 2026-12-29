<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { INK, WARNING } from './styles';
</script>

<template>
  <div class="mt-3 flex items-start gap-2 rounded-xl bg-warning/15 px-3 py-2.5" role="alert">
    <UIcon name="warning" size="sm" :class="cn('mt-0.5 shrink-0', WARNING)" />
    <div :class="cn('min-w-0 flex-1 text-sm', INK)"><slot /></div>
  </div>
</template>
