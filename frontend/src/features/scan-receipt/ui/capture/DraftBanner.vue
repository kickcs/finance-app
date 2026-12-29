<script lang="ts">
export interface DraftPreview {
  itemCount: number;
  totalAmount: number;
  currency: string;
}
</script>

<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { countItems, plainAmount } from '../../model/receiptText';
import { FOCUS_RING_ON_DARK } from '../styles';

defineProps<{ draft: DraftPreview }>();
const emit = defineEmits<{ resume: []; discard: [] }>();
</script>

<template>
  <div class="rounded-2xl bg-surface-dark text-white shadow-lg">
    <div class="flex items-center gap-1.5 pl-3.5 pr-1 pt-2">
      <div class="min-w-0 flex-1 leading-snug">
        <p class="text-body font-semibold">Продолжить прошлый чек?</p>
        <p class="text-body-sm tabular-nums text-text-secondary-dark">
          {{ countItems(draft.itemCount) }} на {{ plainAmount(draft.totalAmount, draft.currency) }}
        </p>
      </div>
      <button
        type="button"
        aria-label="Удалить черновик"
        :class="
          cn(
            'flex size-11 shrink-0 items-center justify-center rounded-xl text-text-secondary-dark',
            FOCUS_RING_ON_DARK,
          )
        "
        @click="emit('discard')"
      >
        <UIcon name="delete" size="sm" />
      </button>
    </div>
    <button
      type="button"
      :class="
        cn(
          'mt-2 min-h-11 w-full rounded-b-2xl border-t border-white/10 px-3.5 text-left font-semibold text-primary-hover',
          FOCUS_RING_ON_DARK,
        )
      "
      @click="emit('resume')"
    >
      Продолжить
    </button>
  </div>
</template>
