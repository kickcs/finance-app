<script setup lang="ts">
import { computed } from 'vue';
import { useAmountInput } from '@/shared/lib/hooks/useAmountInput';
import { cn } from '@/shared/lib/utils';
import { formatKeypadDraft } from './keypad';

/**
 * Сумма героем для шторок с `AmountKeypad` — та же механика `useAmountInput`, что у
 * «Новой транзакции». На компьютере вместо клавиатуры под суммой лежит скрытое поле.
 */
const props = withDefaults(
  defineProps<{
    currency: string;
    currencySymbol: string;
    autofocus?: boolean;
    /**
     * Сумму набирают на `AmountKeypad`: поля нет, иначе тап по сумме открыл бы
     * системную клавиатуру, а шторка по высоте содержимого под неё не подстраивается.
     */
    keypad?: boolean;
    /** Черновик из `useKeypadAmount`: с клавиатуры набирают «12,», которого в числе нет. */
    draft?: string;
    label?: string;
  }>(),
  { autofocus: false, keypad: false, label: 'Сумма' },
);

const amount = defineModel<number>({ required: true });

const {
  inputRef: hiddenInputRef,
  rawValue,
  displayAmount,
  isFocused,
  onInput,
} = useAmountInput({
  amount: () => amount.value,
  currency: () => props.currency,
  autofocus: () => props.autofocus,
  onChange: (value) => (amount.value = value),
});

const shownAmount = computed(() =>
  props.keypad && props.draft !== undefined ? formatKeypadDraft(props.draft) : displayAmount.value,
);
// Начатая «0,» уже набрана — гасить её серым как пустую сумму незачем.
const isEmpty = computed(() => !amount.value && !(props.keypad && props.draft));

// Суммы в сумах — семь-восемь цифр; длиннее на крупном кегле в шторку не влезает.
const sizeClass = computed(() =>
  shownAmount.value.replace(/\D/g, '').length <= 8 ? 'text-display' : 'text-h1',
);
</script>

<template>
  <!-- Скрытый input под всей строкой: тап в любое место суммы ставит в неё фокус. -->
  <div :class="cn('relative py-1', !keypad && 'cursor-text')">
    <input
      v-if="!keypad"
      ref="hiddenInputRef"
      type="text"
      inputmode="decimal"
      :value="rawValue"
      :aria-label="label"
      data-testid="keypad-amount-input"
      class="absolute inset-0 h-full w-full cursor-text opacity-0 caret-transparent"
      @input="onInput"
      @keydown.enter.prevent
    />

    <div class="pointer-events-none flex items-baseline justify-center gap-1.5">
      <span
        data-testid="keypad-amount-display"
        :aria-live="keypad ? 'polite' : undefined"
        :class="
          cn(
            'keypad-amount font-bold leading-none tracking-tight tabular-nums',
            sizeClass,
            isEmpty
              ? 'text-text-tertiary-light dark:text-text-tertiary-dark'
              : 'text-text-primary-light dark:text-text-primary-dark',
          )
        "
      >
        {{ shownAmount }}
      </span>

      <!-- С клавиатурой на экране фокуса нет, но курсор всё равно горит: сумма набирается сюда. -->
      <span
        :class="
          cn(
            'inline-block h-9 w-[2px] self-center rounded-full transition-opacity duration-150',
            isFocused || keypad ? 'bg-primary animate-caret-blink' : 'opacity-0',
          )
        "
      />

      <span class="text-body-lg leading-none text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ currencySymbol }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.keypad-amount {
  transition:
    font-size 200ms cubic-bezier(0.4, 0, 0.2, 1),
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
  .animate-caret-blink {
    animation: none;
  }
  .keypad-amount {
    transition: none;
  }
}
</style>
