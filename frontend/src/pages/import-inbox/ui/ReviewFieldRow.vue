<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';

withDefaults(
  defineProps<{
    label: string;
    icon?: string;
    /** Уточнение у подписи: маска карты у счёта. */
    hint?: string;
    value?: string | null;
    placeholder?: string;
    disabled?: boolean;
    /** Внутри строки инбокса: без иконки, подпись под названием операции. */
    nested?: boolean;
  }>(),
  { icon: undefined, hint: undefined, value: null, placeholder: 'Выбрать' },
);
</script>

<template>
  <button
    type="button"
    :disabled="disabled"
    :class="
      cn(
        'w-full min-h-11 flex items-center gap-3 text-left text-sm outline-none transition-colors active:bg-surface-light dark:active:bg-surface-dark focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-60',
        nested ? 'pl-[3.75rem] pr-3 py-2' : 'px-3.5 py-3',
      )
    "
  >
    <UIcon
      v-if="icon && !nested"
      :name="icon"
      size="sm"
      class="text-text-tertiary-light dark:text-text-tertiary-dark shrink-0"
    />
    <span class="shrink-0 text-text-secondary-light dark:text-text-secondary-dark">
      {{ label }}
      <span v-if="hint" class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ hint }}
      </span>
    </span>
    <span
      class="flex-1 min-w-0 truncate text-right"
      :class="
        value
          ? 'font-medium text-text-primary-light dark:text-text-primary-dark'
          : 'text-text-tertiary-light dark:text-text-tertiary-dark'
      "
    >
      {{ value || placeholder }}
    </span>
    <UIcon
      name="chevron_right"
      size="sm"
      class="text-text-tertiary-light dark:text-text-tertiary-dark shrink-0"
    />
  </button>
</template>
