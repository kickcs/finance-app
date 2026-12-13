<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';
import {
  getCurrencySymbol,
  formatCurrency,
  COMPACT_BARE_FORMAT,
} from '@/shared/lib/format/currency';
import { getCachedDateFormat } from '@/shared/lib/format/intlCache';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { useFinancialPeriod } from '@/shared/lib/hooks/useFinancialPeriod';
import { useIsDesktop } from '@/shared/lib/platform';
import { applyBudgetKey, type BudgetKey } from '../model/keypad';
import BudgetAmountInput from './BudgetAmountInput.vue';
import BudgetKeypad from './BudgetKeypad.vue';

const props = defineProps<{
  modelValue: boolean;
  currentAmount?: number;
  isOverride?: boolean;
  isSaving?: boolean;
  /** Расход прошлого финансового месяца в валюте пользователя — для подсказки «как в прошлом месяце». */
  suggestedAmount?: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  save: [amount: number];
  reset: [];
}>();

const { currency } = useUserCurrency();
const { currentBounds } = useFinancialPeriod();
// На компьютере сумму печатают с клавиатуры, на телефоне — со своей: системная накрыла бы шторку.
const isDesktop = useIsDesktop();

const amount = ref(0);

// immediate: страница монтирует шторку сразу открытой, и без него первый показ шёл с пустой суммой.
watch(
  () => props.modelValue,
  (isOpen) => {
    if (isOpen) amount.value = props.currentAmount ?? 0;
  },
  { immediate: true },
);

const currencySymbol = computed(() => getCurrencySymbol(currency.value));

// Финансовый месяц может начинаться не с первого числа — показываем, к каким дням относится сумма.
const periodLabel = computed(() => {
  const { start, end } = currentBounds.value;
  const lastDay = new Date(end.getTime() - 1);
  return getCachedDateFormat('ru-RU', { day: 'numeric', month: 'long' }).formatRange(
    start,
    lastDay,
  );
});

const suggestion = computed(() => {
  const value = Math.round(props.suggestedAmount ?? 0);
  return value > 0 ? value : null;
});

// Символ валюты тот же, что у суммы выше: Intl для UZS печатает «UZS» вместо «сўм».
const suggestionLabel = computed(() =>
  suggestion.value === null
    ? ''
    : `Как в прошлом месяце — ${formatCurrency(suggestion.value, currency.value, COMPACT_BARE_FORMAT)} ${currencySymbol.value}`,
);

const canSave = computed(
  () => amount.value > 0 && amount.value !== (props.currentAmount ?? 0) && !props.isSaving,
);

function onKey(key: BudgetKey) {
  amount.value = applyBudgetKey(amount.value, key);
}

function handleSave() {
  if (!canSave.value) return;
  emit('save', amount.value);
}
</script>

<template>
  <UOverlay
    :model-value="modelValue"
    title="Бюджет на месяц"
    desktop="dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="flex flex-col gap-2.5">
      <div class="flex flex-col gap-1">
        <p
          data-testid="budget-period"
          class="text-center text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ periodLabel }}
        </p>

        <BudgetAmountInput
          v-model="amount"
          :currency="currency"
          :currency-symbol="currencySymbol"
          :autofocus="modelValue"
          :keypad="!isDesktop"
        />
      </div>

      <div v-if="suggestion !== null" class="flex justify-center">
        <button
          type="button"
          data-testid="budget-suggestion"
          :aria-pressed="amount === suggestion"
          :class="
            cn(
              'rounded-lg border px-3.5 py-1.5 text-body-sm font-medium transition-colors',
              amount === suggestion
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border-light dark:border-border-dark text-text-secondary-light dark:text-text-secondary-dark hover:text-text-primary-light dark:hover:text-text-primary-dark',
            )
          "
          @click="amount = suggestion"
        >
          {{ suggestionLabel }}
        </button>
      </div>

      <p
        v-if="isOverride"
        data-testid="budget-override-note"
        class="rounded-xl bg-surface-light px-3 py-2.5 text-body-sm text-text-secondary-light dark:bg-surface-dark dark:text-text-secondary-dark"
      >
        Эта сумма — только на текущий месяц.
        <button
          type="button"
          data-testid="reset-btn"
          :disabled="isSaving"
          class="rounded-sm font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-primary-hover"
          @click="emit('reset')"
        >
          Вернуть сумму по умолчанию
        </button>
      </p>

      <!-- Клавиатура и кнопка — отдельная группа: подсказка не должна липнуть к клавишам. -->
      <BudgetKeypad v-if="!isDesktop" class="mt-3" @press="onKey" />

      <UButton
        variant="primary"
        size="xl"
        full-width
        :class="cn(!isDesktop && 'mt-1')"
        data-testid="save-btn"
        :loading="isSaving"
        :disabled="!canSave"
        @click="handleSave"
      >
        Сохранить
      </UButton>
    </div>
  </UOverlay>
</template>
