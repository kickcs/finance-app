<script setup lang="ts">
import { computed } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import { UIcon } from '@/shared/ui/icon';
import { useHaptics } from '@/shared/lib/haptics';
import type { KeypadKey } from './keypad';

const props = withDefaults(
  defineProps<{
    /** Валюта с дробью (доллары, рубли): вместо «000» — запятая. */
    decimal?: boolean;
  }>(),
  { decimal: false },
);

const emit = defineEmits<{ press: [key: KeypadKey] }>();

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

// «000» вместо запятой у сумов: они целые и исчисляются миллионами.
const keys = computed(() => [
  ...DIGITS.map((key) => ({ key, label: key })),
  props.decimal ? { key: 'decimal' as const, label: ',' } : { key: '000' as const, label: '000' },
  { key: '0' as const, label: '0' },
]);

const LONG_PRESS_MS = 500;

const KEY_CLASS =
  'flex h-12 items-center justify-center rounded-xl bg-surface-light dark:bg-surface-dark text-h3 font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark transition-colors active:bg-border-light dark:active:bg-border-dark select-none touch-manipulation [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const { trigger } = useHaptics();

// Свой таймер вместо onLongPress из VueUse: тот не слушает pointercancel,
// и начатый с ⌫ жест прокрутки стёр бы всю сумму.
let cleared = false;
const { start, stop } = useTimeoutFn(
  () => {
    cleared = true;
    trigger('selection');
    emit('press', 'clear');
  },
  LONG_PRESS_MS,
  { immediate: false },
);

function onBackspaceDown() {
  cleared = false;
  start();
}

// Клик после удержания уже отработан очисткой — второй раз стирать нечего.
function onBackspaceClick() {
  if (cleared) {
    cleared = false;
    return;
  }
  emit('press', 'backspace');
}
</script>

<template>
  <div class="grid grid-cols-3 gap-2" data-testid="amount-keypad">
    <button
      v-for="{ key, label } in keys"
      :key="key"
      type="button"
      :data-testid="`keypad-key-${key}`"
      :aria-label="key === 'decimal' ? 'Запятая' : undefined"
      :class="KEY_CLASS"
      @click="emit('press', key)"
    >
      {{ label }}
    </button>
    <button
      type="button"
      data-testid="keypad-key-backspace"
      aria-label="Стереть, удерживайте, чтобы очистить"
      :class="KEY_CLASS"
      @pointerdown="onBackspaceDown"
      @pointerup="stop"
      @pointerleave="stop"
      @pointercancel="stop"
      @contextmenu.prevent
      @click="onBackspaceClick"
    >
      <UIcon name="backspace" size="lg" />
    </button>
  </div>
</template>
