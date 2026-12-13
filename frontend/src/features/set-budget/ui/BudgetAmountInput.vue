<script setup lang="ts">
import { computed } from 'vue';
import { useAmountInput } from '@/shared/lib/hooks/useAmountInput';
import { cn } from '@/shared/lib/utils';

/**
 * Сумма бюджета героем — та же механика `useAmountInput`, что у «Новой транзакции».
 * `AmountHeadline` оттуда не взять: он из другой фичи и несёт выбор счёта и валюты.
 */
const props = defineProps<{
  currency: string;
  currencySymbol: string;
  autofocus?: boolean;
  /**
   * Сумму набирают на `BudgetKeypad`: поля нет, иначе тап по сумме открыл бы
   * системную клавиатуру, а шторка по высоте содержимого под неё не подстраивается.
   */
  keypad?: boolean;
}>();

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

// Бюджет в сумах — семь-восемь цифр; длиннее на крупном кегле в шторку не влезает.
const sizeClass = computed(() =>
  displayAmount.value.replace(/\D/g, '').length <= 8 ? 'text-display' : 'text-h1',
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
      aria-label="Сумма бюджета"
      data-testid="budget-amount-input"
      class="absolute inset-0 h-full w-full cursor-text opacity-0 caret-transparent"
      @input="onInput"
      @keydown.enter.prevent
    />

    <div class="pointer-events-none flex items-baseline justify-center gap-1.5">
      <span
        data-testid="budget-amount-display"
        :aria-live="keypad ? 'polite' : undefined"
        :class="
          cn(
            // Размер — до leading-none: после него tailwind-merge выбросил бы leading.
            sizeClass,
            'budget-amount font-bold leading-none tracking-tight tabular-nums',
            amount
              ? 'text-text-primary-light dark:text-text-primary-dark'
              : 'text-text-tertiary-light dark:text-text-tertiary-dark',
          )
        "
      >
        {{ displayAmount }}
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
.budget-amount {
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
  .budget-amount {
    transition: none;
  }
}
</style>
