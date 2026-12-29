<script setup lang="ts">
import { UButton } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { INK, MUTED } from '../styles';

defineProps<{ manualMode: boolean }>();
const emit = defineEmits<{ add: []; retake: [] }>();
</script>

<template>
  <div class="pb-3 pt-14">
    <h2 :class="cn('text-h3 font-semibold', INK)">
      {{ manualMode ? 'Позиций пока нет' : 'Позиции не найдены' }}
    </h2>
    <p :class="cn('mb-5 mt-1.5', MUTED)">
      {{
        manualMode
          ? 'Впишите первую, итог посчитается сам.'
          : 'Снимите чек ближе или впишите позиции сами.'
      }}
    </p>
    <div class="flex flex-col gap-2">
      <UButton size="xl" full-width @click="emit('add')">
        {{ manualMode ? 'Добавить позицию' : 'Добавить вручную' }}
      </UButton>
      <UButton v-if="!manualMode" variant="secondary" size="xl" full-width @click="emit('retake')">
        Переснять чек
      </UButton>
    </div>
  </div>
</template>
