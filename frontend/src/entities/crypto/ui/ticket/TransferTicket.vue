<script setup lang="ts">
import { provide, toRef } from 'vue';
import { cn } from '@/shared/lib/utils';
import { TICKET_BACKDROP, TICKET_SURFACE, type TicketBackdrop } from './ticketBackdrop';

/**
 * «Билет» перевода: сверху «ушло», снизу «пришло», между ними разрез с курсом. Вырезы по краям
 * разреза закрашены фоном под билетом, поэтому билет должен знать, на чём лежит.
 */
const props = withDefaults(defineProps<{ backdrop?: TicketBackdrop }>(), { backdrop: 'page' });

defineSlots<{
  top(): unknown;
  seam(): unknown;
  bottom(): unknown;
  /** Штамп «Записано» поверх билета: позиционируется сам, билет — `relative`. */
  stamp?(): unknown;
}>();

provide(TICKET_BACKDROP, toRef(props, 'backdrop'));

const HOLE = 'absolute top-1/2 size-[18px] -translate-y-1/2 rounded-full';
</script>

<template>
  <div :class="cn('relative rounded-2xl', TICKET_SURFACE[backdrop].body)" data-testid="ticket">
    <div class="px-3.5 pb-3 pt-2.5">
      <slot name="top" />
    </div>

    <div class="relative flex min-h-[30px] items-center justify-center py-1">
      <span
        aria-hidden="true"
        class="absolute inset-x-[18px] top-1/2 border-t-[1.5px] border-dashed border-text-tertiary-light/40 dark:border-text-tertiary-dark/40"
      />
      <span aria-hidden="true" :class="cn(HOLE, '-left-[9px]', TICKET_SURFACE[backdrop].hole)" />
      <span aria-hidden="true" :class="cn(HOLE, '-right-[9px]', TICKET_SURFACE[backdrop].hole)" />
      <slot name="seam" />
    </div>

    <div class="px-3.5 pb-3 pt-2.5">
      <slot name="bottom" />
    </div>

    <slot name="stamp" />
  </div>
</template>
