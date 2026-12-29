<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { UButton, UIcon } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useCountUp } from '@/shared/lib/hooks/useCountUp';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import type { MissingPayment } from '../../model/missingPayment';
import { plainAmount } from '../../model/receiptText';
import { SHEET_MODES, type ReceiptStep, type SheetMode } from '../../model/sheetModes';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import { animateHeight } from '../motion';
import { INK, LINE, MUTED, WARNING } from '../styles';

/** Панель под списком: содержимое шага и всегда видимые итог с основной кнопкой. */
const props = defineProps<{
  wizard: ReceiptWizard;
  mode: SheetMode;
  error: string | null;
  /** Чек только что распознан: итог набегает с нуля. */
  fresh: boolean;
}>();

const emit = defineEmits<{
  go: [step: ReceiptStep];
  submit: [];
  /** Чего-то не хватает: показать, где это заполнить. */
  fix: [target: MissingPayment['target']];
}>();

const {
  items,
  participants,
  payer,
  myShareTotal,
  totalAmount,
  chargesAmount,
  currency,
  missingPayment,
  isSubmitting,
  isSuccess,
} = props.wizard;

const isDesktop = useIsDesktop();
const content = useTemplateRef<HTMLElement>('content');

const locked = computed(() => isSubmitting.value || isSuccess.value);
const missing = computed(() => (props.mode === 'payment' ? missingPayment.value : null));
/** Платил другой: в итоге важен только свой долг. */
const isMyDebt = computed(() => props.mode === 'payment' && !!payer.value);

const isStarted = ref(!props.fresh);
onMounted(() => (isStarted.value = true));
const { amount } = useCountUp(
  {
    amount: () => {
      if (!isStarted.value) return 0;
      return isMyDebt.value ? myShareTotal.value : totalAmount.value;
    },
  },
  { duration: () => (props.fresh ? 900 : 380) },
);

const caption = computed(() => {
  if (missing.value) return missing.value.hint;
  if (isMyDebt.value) return 'Ваш долг';
  if (chargesAmount.value <= 0) return 'Всего';
  if (props.mode !== 'items') return 'Всего со сборами';
  return `Всего, сборы ${plainAmount(chargesAmount.value, currency.value)}`;
});

const action = computed(() => {
  if (isSuccess.value) return { label: 'Записано', description: 'Чек записан' };
  if (missing.value) return { label: missing.value.action, description: missing.value.hint };
  return SHEET_MODES[props.mode].action;
});

const canContinue = computed(
  () =>
    ({
      items: items.value.length > 0,
      people: participants.value.length > 0,
      payment: true,
    })[props.mode],
);

/** «Дальше» и «Записать» — одна кнопка: второе касание двойного нажатия не должно записать чек. */
const DOUBLE_TAP_MS = 400;
let lastAdvanceAt = -Infinity;

function handleAction() {
  if (performance.now() - lastAdvanceAt < DOUBLE_TAP_MS) return;
  if (missing.value) {
    emit('fix', missing.value.target);
    return;
  }
  const { next } = SHEET_MODES[props.mode];
  if (next === null) {
    emit('submit');
    return;
  }
  lastAdvanceAt = performance.now();
  emit('go', next);
}

// Шаги разной высоты: панель растёт вверх, кнопка остаётся на месте
watch(
  () => props.mode,
  async () => {
    const el = content.value;
    if (!el || isDesktop.value) return;
    const before = el.offsetHeight;
    await nextTick();
    animateHeight(el, before, el.offsetHeight);
  },
);
</script>

<template>
  <section
    aria-label="Панель чека"
    data-testid="receipt-dock"
    :class="
      cn(
        'relative z-10 flex flex-col',
        isDesktop
          ? 'min-h-0 border-l bg-card-light dark:bg-card-dark'
          : 'max-h-[84%] shrink-0 bg-background-light dark:bg-background-dark',
        !isDesktop && mode !== 'people' && 'border-t',
        LINE,
      )
    "
  >
    <div
      ref="content"
      data-testid="dock-panel"
      :class="cn('flex min-h-0 flex-col', isDesktop && 'flex-1')"
      :inert="locked"
    >
      <div
        :key="mode"
        :class="
          cn(
            'dock-content flex min-h-0 flex-col transition-opacity',
            isDesktop && 'flex-1',
            isSubmitting && 'opacity-50',
          )
        "
      >
        <slot />
      </div>
    </div>

    <footer
      :class="
        cn(
          'shrink-0 pt-3',
          isDesktop
            ? ['border-t px-5 pb-5', LINE]
            : 'px-4 pb-[calc(0.75rem+var(--safe-area-inset-bottom))]',
        )
      "
    >
      <p
        v-if="error"
        role="alert"
        class="mb-2 flex items-start gap-2 text-sm font-medium text-danger"
      >
        <UIcon name="error" size="sm" class="mt-px shrink-0" />
        <span class="min-w-0 break-words">{{ error }}</span>
      </p>
      <slot v-else name="outcome" />
      <div class="flex items-center gap-4">
        <div class="min-w-0 flex-1">
          <p
            :key="caption"
            :class="cn('swap text-body-sm leading-tight', missing ? WARNING : MUTED)"
            data-testid="dock-caption"
          >
            {{ caption }}
          </p>
          <p :class="cn('truncate text-h3 font-bold tabular-nums', INK)" data-testid="dock-total">
            {{ formatCurrency(amount, currency) }}
          </p>
        </div>
        <UButton
          size="xl"
          class="min-w-34"
          :aria-label="action.description"
          :loading="isSubmitting"
          :disabled="!canContinue || isSuccess"
          @click="handleAction"
        >
          <span :key="action.label" class="swap">{{ action.label }}</span>
        </UButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.dock-content {
  animation: dock-content-in 220ms ease-out;
}
@keyframes dock-content-in {
  from {
    opacity: 0;
  }
}
.swap {
  display: block;
  animation: swap-in 200ms ease-out;
}
@keyframes swap-in {
  from {
    opacity: 0;
    transform: translateY(5px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dock-content,
  .swap {
    animation: none;
  }
}
</style>
