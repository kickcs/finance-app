<script setup lang="ts">
import { useTicketRaisedClass } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import { QUICK_SHARES } from '../model/conversionRules';

/** «25% / 50% / Всё» под суммой в билете. Отдельный компонент — ради фона от подложки билета. */
defineProps<{ disabled?: boolean }>();

const emit = defineEmits<{ pick: [fraction: number] }>();

const raised = useTicketRaisedClass();
</script>

<template>
  <div class="mt-2 flex gap-1.5">
    <button
      v-for="share in QUICK_SHARES"
      :key="share.label"
      type="button"
      :disabled="disabled"
      class="h-8 rounded-full px-3 text-xs font-semibold text-text-secondary-light transition-opacity active:opacity-80 disabled:opacity-60 dark:text-text-secondary-dark"
      :class="raised"
      :data-testid="`quick-share-${share.fraction}`"
      @click="emit('pick', share.fraction)"
    >
      {{ share.label }}
    </button>
  </div>
</template>
