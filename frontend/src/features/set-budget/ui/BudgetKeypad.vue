<script setup lang="ts">
import { useTimeoutFn } from '@vueuse/core';
import { UIcon } from '@/shared/ui/icon';
import { useHaptics } from '@/shared/lib/haptics';
import type { BudgetKey } from '../model/keypad';

const emit = defineEmits<{ press: [key: BudgetKey] }>();

// «000» вместо точки: бюджет целый и в сумах исчисляется миллионами.
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0'] as const;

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
  <div class="grid grid-cols-3 gap-2" data-testid="budget-keypad">
    <button
      v-for="key in KEYS"
      :key="key"
      type="button"
      :data-testid="`budget-key-${key}`"
      :class="KEY_CLASS"
      @click="emit('press', key)"
    >
      {{ key }}
    </button>
    <button
      type="button"
      data-testid="budget-key-backspace"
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
