<script lang="ts">
export interface DraftPreview {
  itemCount: number;
  totalAmount: number;
  currency: string;
}
</script>

<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { pluralize } from '@/shared/lib/format/pluralize';
import { formatCurrency } from '@/shared/lib/format/currency';

defineProps<{
  draft: DraftPreview;
}>();

const emit = defineEmits<{
  resume: [];
  discard: [];
}>();
</script>

<template>
  <div class="flex items-center gap-1 rounded-2xl bg-card-dark py-2 pl-4 pr-1 text-white shadow-lg">
    <div class="min-w-0 flex-1">
      <p class="text-body-sm font-semibold">Продолжить прошлый чек?</p>
      <p class="truncate text-caption tabular-nums text-text-secondary-dark">
        {{ draft.itemCount }} {{ pluralize(draft.itemCount, 'позиция', 'позиции', 'позиций') }} на
        {{ formatCurrency(draft.totalAmount, draft.currency) }}
      </p>
    </div>
    <button
      type="button"
      class="h-11 shrink-0 rounded-xl bg-primary px-3.5 text-body-sm font-semibold transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      @click="emit('resume')"
    >
      Продолжить
    </button>
    <button
      type="button"
      aria-label="Удалить черновик"
      class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-secondary-dark transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      @click="emit('discard')"
    >
      <UIcon name="delete" size="sm" />
    </button>
  </div>
</template>
