<script setup lang="ts">
import { computed } from 'vue';
import { UButton } from '@/shared/ui/button';
import { settleVerb } from '../lib/settleLabels';
import type { DebtDirection } from '../model/types';

/** Пара «Вернул всё / Вернул часть» — одна на экране долга, в «Записке» и под фильтром списка. */
const props = withDefaults(
  defineProps<{
    direction: DebtDirection;
    personName: string;
    disabled?: boolean;
    size?: 'md' | 'lg';
  }>(),
  { disabled: false, size: 'md' },
);

const emit = defineEmits<{ all: []; part: [] }>();

const verb = computed(() => settleVerb(props.direction, props.personName));
</script>

<template>
  <div class="grid grid-cols-2 gap-2">
    <UButton
      variant="primary"
      :size="size"
      full-width
      data-testid="settle-all-btn"
      :disabled="disabled"
      @click="emit('all')"
    >
      {{ verb }} всё
    </UButton>
    <UButton
      variant="secondary"
      :size="size"
      full-width
      data-testid="settle-part-btn"
      :disabled="disabled"
      @click="emit('part')"
    >
      {{ verb }} часть
    </UButton>
  </div>
</template>
