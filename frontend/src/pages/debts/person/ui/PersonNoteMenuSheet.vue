<script setup lang="ts">
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon } from '@/shared/ui/icon';
import { FORGIVE_LABEL, workOffLabel, type DebtDirection } from '@/entities/debt';

/** «⋯» «Записки»: редкие способы закрыть долги и всё, что не про деньги. */
const props = defineProps<{
  modelValue: boolean;
  direction: DebtDirection;
  personName: string;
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

interface MenuItem {
  id: string;
  icon: string;
  label: () => string;
  visible: () => boolean;
  run: () => void;
}

const hasOpenDebts = () => !props.settled;

const ITEMS: MenuItem[] = [
  {
    id: 'forgive',
    icon: 'volunteer_activism',
    label: () => FORGIVE_LABEL,
    visible: hasOpenDebts,
    run: () => emit('forgive'),
  },
  {
    id: 'work',
    icon: 'handyman',
    label: () => workOffLabel(props.direction, props.personName),
    visible: hasOpenDebts,
    run: () => emit('work'),
  },
  {
    id: 'add',
    icon: 'add',
    label: () => (props.direction === 'given' ? 'Дать ещё' : 'Взять ещё'),
    visible: () => true,
    run: () => emit('add'),
  },
  {
    id: 'share',
    icon: 'share',
    label: () => 'Поделиться',
    visible: () => props.canShare,
    run: () => emit('share'),
  },
];

function pick(item: MenuItem) {
  emit('update:modelValue', false);
  item.run();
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
          v-if="item.visible()"
          type="button"
          :data-testid="`person-note-${item.id}`"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-body-sm text-text-primary-light transition-colors hover:bg-surface-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-primary-dark dark:hover:bg-surface-dark"
          @click="pick(item)"
        >
          <UIcon
            :name="item.icon"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
          {{ item.label() }}
        </button>
      </template>
    </div>
  </UOverlay>
</template>
