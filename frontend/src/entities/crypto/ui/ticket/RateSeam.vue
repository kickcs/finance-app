<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { cn } from '@/shared/lib/utils';
import type { RateDeviation } from '../../model/amounts';
import { useTicketRaisedClass } from './ticketBackdrop';
import { pickSeamFit, type SeamFit } from './ticketFit';

/**
 * Содержимое разреза билета: курс пилюлей и отклонение от рынка отдельной плашкой. В состояниях
 * `idle` (подсказка) и `error` — одна пилюля с текстом, плашки нет.
 */
const props = withDefaults(
  defineProps<{
    main: string;
    deviation?: RateDeviation | null;
    state?: 'rate' | 'idle' | 'error';
  }>(),
  { deviation: null, state: 'rate' },
);

const raised = useTicketRaisedClass();

const deviation = computed(() => (props.state === 'rate' ? props.deviation : null));

const PILL = 'rounded-full px-2.5 py-0.5 text-xs';
const DEVIATION_PILL = 'shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold';
/** Между курсом и плашкой — `gap-1`. */
const PILL_GAP = 4;

const mainClass = computed(() => {
  if (props.state === 'error') return 'bg-danger-light font-semibold text-danger';
  if (props.state === 'idle') {
    return cn(raised.value, 'font-medium text-text-tertiary-light dark:text-text-tertiary-dark');
  }
  return cn(raised.value, 'font-semibold text-text-primary-light dark:text-text-primary-dark');
});

const deviationClass = computed(() =>
  deviation.value?.tone === 'warning'
    ? 'bg-warning-light text-warning'
    : cn(raised.value, 'text-text-secondary-light dark:text-text-secondary-dark'),
);

const rootRef = ref<HTMLElement | null>(null);
const mainMeasureRef = ref<HTMLElement | null>(null);
const fullMeasureRef = ref<HTMLElement | null>(null);
const shortMeasureRef = ref<HTMLElement | null>(null);
const fit = ref<SeamFit>('full');

// Меряем невидимые копии в одну строку, а не сам разрез: иначе укорачивание раскачивалось бы —
// укоротили, влезло, вернули полный текст, снова не влезло.
function measure() {
  const root = rootRef.value;
  const [main, full, short] = [mainMeasureRef.value, fullMeasureRef.value, shortMeasureRef.value];
  if (!root || !main || !full || !short) {
    fit.value = 'full';
    return;
  }
  const style = getComputedStyle(root);
  const available =
    root.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
  // Ещё не разложен (скрыт или вне документа) — мерить нечего.
  if (available <= 0) return;
  fit.value = pickSeamFit({
    available,
    main: main.offsetWidth,
    full: full.offsetWidth,
    short: short.offsetWidth,
    gap: PILL_GAP,
  });
}

onMounted(measure);
useResizeObserver(rootRef, measure);
watch(() => [props.main, deviation.value?.text, deviation.value?.short, props.state], measure, {
  flush: 'post',
});
// Метрики шрифта до его загрузки врут.
if (typeof document !== 'undefined') document.fonts?.ready.then(measure);

// Остаётся одно — предупреждение важнее курса: «в 10 раз дороже рынка» и есть главная новость.
const showMain = computed(() => !(deviation.value?.tone === 'warning' && fit.value === 'single'));

const deviationText = computed(() => {
  const value = deviation.value;
  if (!value) return null;
  if (fit.value === 'short') return value.short;
  if (fit.value === 'single') return value.tone === 'warning' ? value.text : null;
  return value.text;
});
</script>

<template>
  <div
    ref="rootRef"
    role="status"
    :data-state="state"
    :data-fit="fit"
    data-testid="rate-seam"
    class="relative z-[1] flex w-full min-w-0 justify-center px-[18px]"
  >
    <div class="flex min-w-0 items-center gap-1">
      <span
        v-if="showMain"
        :class="cn(PILL, 'min-w-0 text-center', mainClass)"
        data-testid="rate-seam-main"
      >
        {{ main }}
      </span>
      <span
        v-if="deviationText"
        :class="cn(DEVIATION_PILL, deviationClass)"
        :data-tone="deviation?.tone"
        data-testid="rate-seam-deviation"
      >
        {{ deviationText }}
      </span>
    </div>

    <div
      v-if="deviation"
      aria-hidden="true"
      class="pointer-events-none invisible absolute left-0 top-0 h-0 w-0 overflow-hidden"
    >
      <div class="flex w-max">
        <span ref="mainMeasureRef" :class="cn(PILL, 'whitespace-nowrap font-semibold')">
          {{ main }}
        </span>
        <span ref="fullMeasureRef" :class="DEVIATION_PILL">{{ deviation.text }}</span>
        <span ref="shortMeasureRef" :class="DEVIATION_PILL">{{ deviation.short }}</span>
      </div>
    </div>
  </div>
</template>
