<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';
import { UButton, UIcon } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useCountUp } from '@/shared/lib/hooks/useCountUp';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import {
  SHEET_MODE_ORDER,
  SHEET_MODES,
  STEP,
  type ReceiptStep,
  type SheetMode,
} from '../../model/sheetModes';

/** Панель под листом: режимы, содержимое режима и всегда видимые итог с основной кнопкой. */
const props = defineProps<{
  mode: SheetMode;
  totalAmount: number;
  chargesAmount: number;
  currency: string;
  /** Чего не хватает для записи. */
  hint: string | null;
  error: string | null;
  canContinue: boolean;
  isSubmitting: boolean;
  isRecorded: boolean;
}>();

const emit = defineEmits<{
  go: [step: ReceiptStep];
  submit: [];
}>();

const isDesktop = useIsDesktop();
const reducedMotion = usePreferredReducedMotion();
const root = useTemplateRef<HTMLElement>('root');

const activeIndex = computed(() => SHEET_MODE_ORDER.indexOf(props.mode));
const locked = computed(() => props.isSubmitting || props.isRecorded);

const { total } = useCountUp({ total: () => props.totalAmount }, { duration: 260 });

const caption = computed(() => {
  if (props.hint) return props.hint;
  if (props.chargesAmount <= 0) return 'Итого';
  const charges = formatCurrency(props.chargesAmount, props.currency, { showSymbol: false });
  return `Итого, сборы ${charges}`;
});

const action = computed(() =>
  props.isRecorded
    ? { label: 'Записано', description: 'Чек записан' }
    : SHEET_MODES[props.mode].action,
);

/** «Дальше» и «Записать» — одна кнопка: второе касание двойного нажатия не должно записать чек. */
const DOUBLE_TAP_MS = 400;
let lastAdvanceAt = -Infinity;

function handleAction() {
  if (performance.now() - lastAdvanceAt < DOUBLE_TAP_MS) return;
  const { next } = SHEET_MODES[props.mode];
  if (next === null) {
    emit('submit');
    return;
  }
  lastAdvanceAt = performance.now();
  emit('go', next);
}

// Панель меняет высоту скачком, а верхний край едет на transform: без пересчёта раскладки
watch(
  () => props.mode,
  async () => {
    const el = root.value;
    if (!el || isDesktop.value || reducedMotion.value === 'reduce') return;
    const before = el.offsetHeight;
    await nextTick();
    const shift = el.offsetHeight - before;
    if (shift === 0) return;
    el.animate?.([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], {
      duration: 280,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    });
  },
);
</script>

<template>
  <section
    ref="root"
    aria-label="Панель чека"
    data-testid="receipt-dock"
    :class="
      cn(
        'dock flex flex-col bg-background-light dark:bg-background-dark',
        isDesktop
          ? 'absolute inset-y-0 right-0 z-40 w-[25rem] border-l border-border-light pt-4 dark:border-border-dark'
          : 'absolute inset-x-0 bottom-0 max-h-[74%] rounded-t-2xl border-t border-border-light pt-3 dark:border-border-dark',
      )
    "
  >
    <nav aria-label="Режимы чека" class="shrink-0 px-4" :inert="locked">
      <div class="relative grid grid-cols-3 rounded-xl bg-surface-light p-0.5 dark:bg-surface-dark">
        <span
          class="tab-thumb absolute inset-y-0.5 left-0.5 w-[calc((100%-0.25rem)/3)] rounded-lg bg-card-light shadow-sm dark:bg-card-dark"
          :style="{ transform: `translateX(${activeIndex * 100}%)` }"
          aria-hidden="true"
        />
        <button
          v-for="tab in SHEET_MODE_ORDER"
          :key="tab"
          type="button"
          :aria-current="tab === mode ? 'step' : undefined"
          :class="
            cn(
              'relative h-11 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              tab === mode
                ? 'text-text-primary-light dark:text-text-primary-dark'
                : 'text-text-secondary-light dark:text-text-secondary-dark',
            )
          "
          @click="emit('go', STEP[tab])"
        >
          {{ SHEET_MODES[tab].label }}
        </button>
      </div>
    </nav>

    <div v-if="$slots.people" class="shrink-0 px-4 pt-3" :inert="locked">
      <slot name="people" />
    </div>

    <div
      :key="mode"
      data-testid="dock-panel"
      :class="
        cn(
          'dock-panel no-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 transition-opacity empty:hidden',
          isDesktop && 'flex-1',
          isSubmitting && 'opacity-50',
        )
      "
      :inert="locked"
    >
      <slot />
    </div>

    <footer class="mt-auto shrink-0 px-4 pb-[calc(0.75rem+var(--safe-area-inset-bottom))] pt-3">
      <p
        v-if="error"
        role="alert"
        class="mb-2 flex items-start gap-2 text-body-sm font-medium text-danger"
      >
        <UIcon name="error" size="sm" class="mt-px shrink-0" />
        <span class="min-w-0 break-words">{{ error }}</span>
      </p>
      <div class="flex items-center gap-4">
        <div class="min-w-0 flex-1">
          <p
            class="truncate text-caption text-text-secondary-light dark:text-text-secondary-dark"
            data-testid="dock-caption"
          >
            {{ caption }}
          </p>
          <p
            class="truncate font-mono text-body-lg font-bold tabular-nums text-text-primary-light dark:text-text-primary-dark"
            data-testid="dock-total"
          >
            {{ formatCurrency(total, currency) }}
          </p>
        </div>
        <UButton
          size="xl"
          class="min-w-36"
          :aria-label="action.description"
          :loading="isSubmitting"
          :disabled="!canContinue || isRecorded"
          @click="handleAction"
        >
          {{ action.label }}
        </UButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
/* Подкладка: пока панель сжимается, она приподнята и под ней виден был бы лист */
.dock::after {
  position: absolute;
  inset: 100% 0 auto;
  height: 100%;
  background: inherit;
  content: '';
}
.tab-thumb {
  transition: transform 260ms var(--ease-out-quint, ease-out);
}
.dock-panel {
  animation: dock-panel-in 220ms ease-out;
}
@keyframes dock-panel-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tab-thumb {
    transition: none;
  }
  .dock-panel {
    animation: none;
  }
}
</style>
