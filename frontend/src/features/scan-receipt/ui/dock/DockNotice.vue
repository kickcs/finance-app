<script setup lang="ts">
import { UIcon } from '@/shared/ui';
</script>

<template>
  <div class="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5" role="alert">
    <UIcon name="warning" size="sm" class="mt-px shrink-0 text-warning" />
    <div class="min-w-0 flex-1 text-body-sm font-medium text-warning"><slot /></div>
  </div>
</template>
