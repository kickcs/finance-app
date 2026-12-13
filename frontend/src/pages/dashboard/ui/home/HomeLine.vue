<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { vSharedElement, type SharedElementRef } from '@/shared/lib/view-transition';

defineProps<{
  name: string;
  meta?: string | null;
  amount: string;
  /** Цвет суммы; заменяет цвет по умолчанию целиком, вместе с тёмной темой. */
  amountClass?: string;
  /** Цвет черты слева; по умолчанию — цвет разделителей. */
  stripeClass?: string;
  /** Цвет черты из данных (цвет категории); главнее `stripeClass`. */
  stripeColor?: string;
  /** Имя строки — общий элемент с экраном, который она открывает. */
  shared?: SharedElementRef;
}>();

defineEmits<{ click: [] }>();

const NAME_CLASS =
  'flex-1 min-w-0 truncate text-body text-text-primary-light dark:text-text-primary-dark';
</script>

<template>
  <li>
    <button
      type="button"
      :class="
        cn(
          'w-full min-h-10 flex items-baseline gap-2.5 py-2 pl-3.5 pr-1 text-left border-l-2 rounded-r-lg transition-colors active:bg-surface-light dark:active:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          stripeClass ?? 'border-border-light dark:border-border-dark',
        )
      "
      :style="stripeColor ? { borderColor: stripeColor } : undefined"
      @click="$emit('click')"
    >
      <span v-if="shared" v-shared-element="shared" :class="NAME_CLASS">{{ name }}</span>
      <span v-else :class="NAME_CLASS">{{ name }}</span>
      <span
        v-if="meta"
        class="shrink-0 text-body-sm tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        {{ meta }}
      </span>
      <span
        :class="
          cn(
            'shrink-0 text-body font-semibold tabular-nums whitespace-nowrap',
            amountClass ?? 'text-text-primary-light dark:text-text-primary-dark',
          )
        "
      >
        {{ amount }}
      </span>
    </button>
  </li>
</template>
