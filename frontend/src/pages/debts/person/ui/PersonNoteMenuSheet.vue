<script setup lang="ts">
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon } from '@/shared/ui/icon';
import type { DebtDirection } from '@/entities/debt';

/** «⋯» «Записки»: редкие способы закрыть долги и всё, что не про деньги. */
const props = defineProps<{
  modelValue: boolean;
  direction: DebtDirection;
  /** Всё закрыто — гасить нечего, остаются «ещё» и «поделиться». */
  settled: boolean;
  canShare: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  forgive: [];
  work: [];
  add: [];
  share: [];
}>();

type Action = 'forgive' | 'work' | 'add' | 'share';

function pick(action: Action) {
  emit('update:modelValue', false);
  if (action === 'forgive') emit('forgive');
  else if (action === 'work') emit('work');
  else if (action === 'add') emit('add');
  else emit('share');
}

const ITEMS = [
  { id: 'forgive', icon: 'volunteer_activism', label: 'Простить остаток', open: true },
  { id: 'work', icon: 'handyman', label: 'Отработал вместо денег', open: true },
  { id: 'add', icon: 'add', label: '', open: false },
  { id: 'share', icon: 'share', label: 'Поделиться', open: false },
] as const;

function labelOf(item: (typeof ITEMS)[number]): string {
  if (item.id === 'add') return props.direction === 'given' ? 'Дать ещё' : 'Взять ещё';
  if (item.id === 'work' && props.direction === 'taken') return 'Отработали вместо денег';
  return item.label;
}
</script>

<template>
  <UOverlay
    :model-value="modelValue"
    title="Ещё"
    desktop="dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div data-testid="person-note-menu" class="space-y-1">
      <template v-for="item in ITEMS" :key="item.id">
        <button
          v-if="(!item.open || !settled) && (item.id !== 'share' || canShare)"
          type="button"
          :data-testid="`person-note-${item.id}`"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-body-sm text-text-primary-light transition-colors hover:bg-surface-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-primary-dark dark:hover:bg-surface-dark"
          @click="pick(item.id)"
        >
          <UIcon
            :name="item.icon"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
          {{ labelOf(item) }}
        </button>
      </template>
    </div>
  </UOverlay>
</template>
