<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { MUTED } from '../styles';

/** Подпись над полем. `group` — под ней несколько элементов, а не одно поле. */
defineProps<{ label: string; group?: boolean }>();
</script>

<template>
  <component
    :is="group ? 'div' : 'label'"
    :role="group ? 'group' : undefined"
    :aria-label="group ? label : undefined"
    class="block min-w-0"
  >
    <span :class="cn('mb-1.5 block text-body-sm', MUTED)">{{ label }}</span>
    <slot />
  </component>
</template>
