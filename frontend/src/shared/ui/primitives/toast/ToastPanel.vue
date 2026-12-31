<script setup lang="ts">
import { computed } from 'vue';
import type { ToastEntry } from '@/shared/lib/composables/useToast';
import { cn } from '@/shared/lib/utils';
import { pillTint } from './pillTint';

/** Раскрытая плашка: одна операция показывает остаток счёта, серия — список с отменой каждой. */
const props = defineProps<{ entries: ToastEntry[] }>();

const emit = defineEmits<{ action: [id: string] }>();

/** Столько строк видно без прокрутки. */
const MAX_ROWS = 5;

const balance = computed(() =>
  props.entries.length === 1 ? props.entries[0]?.balance : undefined,
);
const isScrollable = computed(() => props.entries.length > MAX_ROWS);

// Внутри длинного списка палец листает, а не смахивает плашку.
function handlePointerDown(event: PointerEvent) {
  if (isScrollable.value) event.stopPropagation();
}
</script>

<template>
  <p
    v-if="balance"
    data-testid="toast-balance"
    class="flex justify-between gap-4 px-4.5 pt-0.5 pb-3.5 text-body-sm whitespace-nowrap text-white/62"
  >
    <span class="truncate">{{ balance.account }}</span>
    <span class="tabular-nums">
      {{ balance.before }}
      <span class="mx-1" aria-label="стало">→</span>
      <b class="font-semibold text-white">{{ balance.after }}</b>
    </span>
  </p>

  <ul
    v-else
    data-testid="toast-series"
    :class="
      cn('px-4.5 pb-2', isScrollable && 'max-h-60 touch-pan-y overflow-y-auto overscroll-contain')
    "
    @pointerdown="handlePointerDown"
  >
    <li
      v-for="entry in entries"
      :key="entry.id"
      class="flex h-11 items-center gap-2.5 text-body-sm"
    >
      <span
        class="h-5 w-0.5 shrink-0 rounded-full"
        :style="{ backgroundColor: entry.mark?.color && pillTint(entry.mark.color) }"
      />
      <span class="min-w-0 flex-1 truncate text-white/62">{{ entry.description }}</span>
      <span class="font-semibold tabular-nums whitespace-nowrap">{{ entry.title }}</span>
      <button
        v-if="entry.action"
        type="button"
        class="-mr-2 h-11 shrink-0 rounded-lg px-2 font-semibold focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none disabled:opacity-50"
        :disabled="entry.busy"
        :aria-label="`${entry.action.label}: ${entry.title}, ${entry.description}`"
        @click.stop="emit('action', entry.id)"
      >
        {{ entry.action.label }}
      </button>
    </li>
  </ul>
</template>
