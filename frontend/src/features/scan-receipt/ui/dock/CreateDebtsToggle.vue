<script setup lang="ts">
import { computed } from 'vue';
import { UToggle } from '@/shared/ui';
import { pluralize } from '@/shared/lib/format/pluralize';

const props = defineProps<{
  modelValue: boolean;
  debtCount: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const outcome = computed(() => {
  if (!props.modelValue || props.debtCount === 0) return 'Запишем 1 транзакцию.';
  const debts = pluralize(props.debtCount, 'долг', 'долга', 'долгов');
  return `Запишем 1 транзакцию и ${props.debtCount} ${debts}.`;
});
</script>

<template>
  <section>
    <label
      v-if="debtCount > 0"
      class="flex min-h-13 cursor-pointer items-center gap-3 rounded-xl bg-surface-light px-3.5 py-2 dark:bg-surface-dark"
    >
      <span class="min-w-0 flex-1">
        <span
          class="block text-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
        >
          Создать долги
        </span>
        <span class="block text-caption text-text-secondary-light dark:text-text-secondary-dark">
          Вернуть деньги с {{ debtCount }}
          {{ pluralize(debtCount, 'человека', 'человек', 'человек') }}
        </span>
      </span>
      <UToggle
        :model-value="modelValue"
        aria-label="Создать долги"
        class="h-11 items-center"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </label>
    <p
      class="mt-2 text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
      data-testid="record-outcome"
    >
      {{ outcome }}
    </p>
  </section>
</template>
