<script setup lang="ts">
import { computed } from 'vue';
import { SwipeableItem, UIcon } from '@/shared/ui';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { calcLineTotal } from '../../model/calcLineTotal';
import { plainAmount, quantityText } from '../../model/receiptText';
import type { ReceiptItem } from '../../model/types';
import { FOCUS_RING, INK, MUTED, ROW_COVER } from '../styles';

const props = defineProps<{ item: ReceiptItem; currency: string; isInvalid: boolean }>();
const emit = defineEmits<{ edit: []; split: []; delete: [] }>();

const isDesktop = useIsDesktop();

const name = computed(() => props.item.name.trim() || 'Без названия');
const quantity = computed(() => quantityText(props.item));

const ICON_BUTTON = `relative flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors ${MUTED} ${FOCUS_RING}`;
</script>

<template>
  <SwipeableItem
    flush
    full-swipe
    :disabled="isDesktop"
    :left-action="{ icon: 'delete', color: 'var(--color-danger)', label: 'Удалить' }"
    :right-action="{ icon: 'call_split', color: 'var(--color-primary)', label: 'Разделить' }"
    @action-left="emit('delete')"
    @action-right="emit('split')"
  >
    <div
      :class="
        cn(
          'relative flex items-center gap-3 bg-background-light py-1 dark:bg-background-dark',
          quantity ? 'min-h-13' : 'min-h-[2.875rem]',
          isInvalid ? 'text-danger' : INK,
        )
      "
    >
      <button
        type="button"
        data-testid="sheet-row-action"
        :aria-label="`Изменить: ${name}`"
        :class="ROW_COVER"
        @click="emit('edit')"
      />
      <span class="pointer-events-none relative min-w-0 flex-1 break-words leading-snug">
        {{ name }}
        <small v-if="quantity" :class="cn('block text-body-sm tabular-nums', !isInvalid && MUTED)">
          {{ quantity }}
        </small>
      </span>
      <span class="pointer-events-none relative shrink-0 font-semibold tabular-nums">
        {{ plainAmount(calcLineTotal(item), currency) }}
      </span>
      <div v-if="isDesktop" class="-mr-3 flex">
        <button
          type="button"
          :aria-label="`Разделить: ${name}`"
          :class="cn(ICON_BUTTON, 'hover:text-primary dark:hover:text-primary-hover')"
          @click="emit('split')"
        >
          <UIcon name="call_split" size="sm" />
        </button>
        <button
          type="button"
          :aria-label="`Удалить: ${name}`"
          :class="cn(ICON_BUTTON, 'hover:text-danger dark:hover:text-danger')"
          @click="emit('delete')"
        >
          <UIcon name="delete" size="sm" />
        </button>
      </div>
      <UIcon
        v-else
        name="chevron_right"
        size="xs"
        class="pointer-events-none relative -ml-1.5 shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </div>
  </SwipeableItem>
</template>
