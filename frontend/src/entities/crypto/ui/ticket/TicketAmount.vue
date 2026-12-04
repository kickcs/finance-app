<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { cn } from '@/shared/lib/utils';
import { useAmountInput } from '@/shared/lib/hooks/useAmountInput';
import { QUANTITY_DECIMALS } from '../../model/amounts';
import { AMOUNT_FONT_MAX, AMOUNT_FONT_MIN, fitFontSize } from './ticketFit';

/**
 * Крупная сумма в «ноге» билета. Скрытый input под нарисованной строкой, как у `HeroAmount`;
 * кегль мельчает, чтобы число целиком влезло рядом с единицей и чипом — троеточием числа не режем.
 */
const props = defineProps<{
  amount: number;
  /** Валюта суммы: от неё зависит, сколько знаков после точки принимает поле. */
  currency?: string | null;
  /** Количество криптовалюты: 8 знаков, даже пока она не выбрана. */
  crypto?: boolean;
  /** Подпись для скринридера: «Списано», «Количество». */
  label: string;
  /** Единица сразу за числом: «UZS», «$». */
  unit?: string;
  /** Сумма из уведомления банка: показывается, но не правится. */
  readonly?: boolean;
  autofocus?: boolean;
}>();

const emit = defineEmits<{ 'update:amount': [value: number] }>();

defineSlots<{
  /** Справа, прижато к краю: чип криптовалюты. */
  suffix?(): unknown;
}>();

const inputId = useId();

const { inputRef, rawValue, displayAmount, isFocused, onInput } = useAmountInput({
  amount: () => props.amount,
  currency: () => props.currency,
  decimals: () => (props.crypto ? QUANTITY_DECIMALS : undefined),
  autofocus: () => props.autofocus && !props.readonly,
  onChange: (value) => emit('update:amount', value),
});

const isEmpty = computed(() => rawValue.value === '');

const rowRef = ref<HTMLElement | null>(null);
const mirrorRef = ref<HTMLElement | null>(null);
const caretRef = ref<HTMLElement | null>(null);
const unitRef = ref<HTMLElement | null>(null);
const suffixRef = ref<HTMLElement | null>(null);
const fontSize = ref(AMOUNT_FONT_MAX);
/** Не влезает и на минимальном кегле — тогда переносим, но не режем. */
const overflows = ref(false);

/** Пиксели запаса: `offsetWidth` округляет, а дробная ширина не должна переносить строку. */
const SAFETY_PX = 2;

// Ширину числа меряет невидимая копия на максимальном кегле с теми же классами. `offsetWidth`,
// а не `getBoundingClientRect`: тот видит scale анимаций перехода.
function fit() {
  const row = rowRef.value;
  const mirror = mirrorRef.value;
  if (!row || !mirror || !row.clientWidth) return;
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  let reserved = SAFETY_PX;
  for (const el of [caretRef.value, unitRef.value, suffixRef.value]) {
    if (el) reserved += el.offsetWidth + gap;
  }
  const available = row.clientWidth - reserved;
  fontSize.value = fitFontSize(mirror.offsetWidth, available);
  overflows.value = (mirror.offsetWidth * AMOUNT_FONT_MIN) / AMOUNT_FONT_MAX > available;
}

onMounted(fit);
useResizeObserver(rowRef, fit);
useResizeObserver(suffixRef, fit);
watch([displayAmount, () => props.unit, () => props.readonly], fit, { flush: 'post' });
if (typeof document !== 'undefined') document.fonts?.ready.then(fit);

const VALUE_CLASS = 'font-bold leading-tight tracking-tight tabular-nums';
</script>

<template>
  <div
    ref="rowRef"
    :class="cn('relative flex min-h-[2.375rem] items-center gap-1.5', !readonly && 'cursor-text')"
    data-testid="ticket-amount"
  >
    <!-- Скрытый input под всей строкой: тап в любом месте ставит фокус. Чип справа лежит выше
         него (relative) и ловит свои тапы сам. -->
    <input
      v-if="!readonly"
      :id="inputId"
      ref="inputRef"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      :value="rawValue"
      :aria-label="label"
      data-testid="ticket-amount-input"
      class="absolute inset-0 h-full w-full cursor-text opacity-0 caret-transparent"
      @input="onInput"
      @keydown.enter.prevent
    />

    <span class="pointer-events-none flex min-w-0 items-baseline gap-1.5">
      <span v-if="readonly" class="sr-only">{{ label }}:</span>
      <span
        :class="
          cn(
            VALUE_CLASS,
            'amount-value min-w-0',
            overflows ? '[overflow-wrap:anywhere]' : 'whitespace-nowrap',
            isEmpty
              ? 'text-text-tertiary-light dark:text-text-tertiary-dark'
              : 'text-text-primary-light dark:text-text-primary-dark',
          )
        "
        :style="{ fontSize: `${fontSize}px` }"
        data-testid="ticket-amount-value"
      >
        {{ displayAmount }}
      </span>
      <span
        v-if="!readonly"
        ref="caretRef"
        aria-hidden="true"
        :class="
          cn(
            'amount-caret w-[2px] shrink-0 self-center rounded-full bg-primary',
            isFocused ? 'animate-caret-blink' : 'opacity-0',
          )
        "
        :style="{ height: `${Math.round(fontSize * 0.9)}px` }"
      />
      <span
        v-if="unit"
        ref="unitRef"
        class="shrink-0 whitespace-nowrap text-base font-semibold text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        {{ unit }}
      </span>
    </span>

    <span v-if="$slots.suffix" ref="suffixRef" class="relative ml-auto flex shrink-0">
      <slot name="suffix" />
    </span>

    <!-- Копия для замера в коробке нулевого размера: шире строки она дала бы шторке
         горизонтальную прокрутку. -->
    <span
      aria-hidden="true"
      class="pointer-events-none invisible absolute left-0 top-0 h-0 w-0 overflow-hidden"
    >
      <span
        ref="mirrorRef"
        :class="cn(VALUE_CLASS, 'block w-max whitespace-pre')"
        :style="{ fontSize: `${AMOUNT_FONT_MAX}px` }"
        v-text="displayAmount"
      />
    </span>
  </div>
</template>

<style scoped>
.amount-value {
  transition:
    font-size 120ms ease-out,
    color 200ms ease;
}

@keyframes caret-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0;
  }
}
.animate-caret-blink {
  animation: caret-blink 1s step-end infinite;
}

@media (prefers-reduced-motion: reduce) {
  .amount-value {
    transition: none;
  }
  .animate-caret-blink {
    animation: none;
  }
}
</style>
