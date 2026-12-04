<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';

/** Название «Другого места». Отступы, кегль и насыщенность значения задаёт родитель. */
defineProps<{
  icon?: string;
  disabled?: boolean;
}>();

const name = defineModel<string>({ required: true });
</script>

<template>
  <label class="flex items-center">
    <UIcon
      v-if="icon"
      :name="icon"
      size="sm"
      class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
    />
    <span
      class="shrink-0 whitespace-nowrap font-normal text-text-secondary-light dark:text-text-secondary-dark"
    >
      Название места
    </span>
    <input
      v-model="name"
      type="text"
      autocomplete="off"
      maxlength="40"
      placeholder="Например, Ledger"
      :disabled="disabled"
      class="min-w-0 flex-1 bg-transparent text-right text-text-primary-light outline-none placeholder:font-medium placeholder:text-text-tertiary-light disabled:opacity-60 dark:text-text-primary-dark dark:placeholder:text-text-tertiary-dark"
      data-testid="place-name-input"
    />
  </label>
</template>
