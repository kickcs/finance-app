<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { MUTED } from '../styles';

/** Подпись над полем, ошибка под ним. `group` — внутри несколько элементов, а не одно поле. */
defineProps<{ label: string; group?: boolean; error?: string }>();
</script>

<template>
  <div class="min-w-0">
    <component
      :is="group ? 'div' : 'label'"
      :role="group ? 'group' : undefined"
      :aria-label="group ? label : undefined"
      class="block"
    >
      <span :class="cn('mb-1.5 block text-body-sm', MUTED)">{{ label }}</span>
      <slot />
    </component>
    <p v-if="error" role="alert" class="mt-1.5 text-body-sm font-medium text-danger">
      {{ error }}
    </p>
  </div>
</template>
