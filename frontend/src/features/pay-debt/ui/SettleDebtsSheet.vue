<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UTabs } from '@/shared/ui/tabs';
import {
  AmountKeypad,
  KeypadAmountInput,
  applyKeypadKey,
  type KeypadKey,
} from '@/shared/ui/keypad';
import { AccountSelector, type AccountWithBalances } from '@/entities/account';
import {
  WorkOffField,
  sortDebtsOldestFirst,
  useDebtCategoryOptions,
  useDebtPaymentForm,
  type Debt,
} from '@/entities/debt';
import { formatCurrency, getCurrencySymbol } from '@/shared/lib/format/currency';
import { pastVerb, toDative } from '@/shared/lib/format/personName';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { useIsDesktop } from '@/shared/lib/platform';
import { useHaptics } from '@/shared/lib/haptics';
import { buildPaymentHint } from '../model/paymentHint';
import type { SettleSheetMode } from '../model/useDebtSettleFlow';
import type { SettlePartSubmit } from '../model/useSettleDebts';

/**
 * «Вернул часть» и «Отработал»: сумма со своей клавиатуры и одна строка о том, куда она
 * пойдёт. Долги гасятся старыми первыми — подсказка считает тем же порядком, что сервер.
 */
const props = defineProps<{
  modelValue: boolean;
  mode: SettleSheetMode;
  /** Открытые долги одной стороны человека; у экрана долга — один. */
  debts: Debt[];
  /** Имя для вопроса, уже замаскированное у приватных долгов. */
  personName: string;
  direction: 'given' | 'taken';
  accounts: AccountWithBalances[];
  /** Счёт по умолчанию — его выбирает поток, шторка только даёт сменить. */
  accountId: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  confirm: [payload: { debts: Debt[] } & SettlePartSubmit];
}>();

const isDesktop = useIsDesktop();
const { trigger } = useHaptics();

const currencies = computed(() => [
  ...new Set(sortDebtsOldestFirst(props.debts).map((d) => d.currency || DEFAULT_CURRENCY)),
]);
const currency = ref(DEFAULT_CURRENCY);
const currencyTabs = computed(() => currencies.value.map((c) => ({ id: c, label: c })));

/** Разные валюты одной суммой не гасятся — работаем с долгами выбранной. */
const scoped = computed(() =>
  props.debts.filter((d) => (d.currency || DEFAULT_CURRENCY) === currency.value),
);
const total = computed(() => scoped.value.reduce((sum, d) => sum + d.remaining_amount, 0));

const { excessCategories, workCategories } = useDebtCategoryOptions(() => props.direction);
const {
  paymentAmount,
  settleWithWork,
  workNote,
  workCategoryId,
  excessCategoryId,
  isOverpayment,
  reset,
} = useDebtPaymentForm({
  remainingAmount: total,
  debtType: () => props.direction,
  excessCategories,
});

const selectedAccountId = ref<string | null>(null);
const isPickingAccount = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    currency.value = currencies.value[0] ?? DEFAULT_CURRENCY;
    reset(0);
    settleWithWork.value = props.mode === 'work';
    selectedAccountId.value = props.accountId;
    isPickingAccount.value = false;
  },
  { immediate: true },
);

// Счета приезжают позже шторки при прямом заходе — подставляем, как только появились.
watch(
  () => props.accountId,
  (id) => {
    if (!selectedAccountId.value) selectedAccountId.value = id;
  },
);

watch(currency, () => (paymentAmount.value = 0));

const isWork = computed(() => props.mode === 'work');
const currencySymbol = computed(() => getCurrencySymbol(currency.value));
const accountName = computed(
  () => props.accounts.find((a) => a.id === selectedAccountId.value)?.name ?? null,
);

const question = computed(() => {
  const name = props.personName;
  if (props.direction === 'taken') {
    return isWork.value ? 'Сколько вы отработали?' : `Сколько вы отдали ${toDative(name)}?`;
  }
  return `Сколько ${pastVerb(name, isWork.value ? 'отработал' : 'вернул')} ${name}?`;
});

const hint = computed(() =>
  buildPaymentHint({
    debts: scoped.value,
    amount: paymentAmount.value,
    direction: props.direction,
    byWork: isWork.value,
  }),
);

const closesEverything = computed(() => paymentAmount.value >= total.value && total.value > 0);

const submitLabel = computed(() => {
  if (paymentAmount.value <= 0) return 'Записать';
  if (closesEverything.value) return scoped.value.length > 1 ? 'Закрыть долги' : 'Закрыть долг';
  const amount = formatCurrency(paymentAmount.value, currency.value, { showSymbol: false });
  return `${isWork.value ? 'Засчитать' : 'Записать'} ${amount}`;
});

const canSubmit = computed(
  () =>
    paymentAmount.value > 0 &&
    !!selectedAccountId.value &&
    (!isOverpayment.value || isWork.value || !!excessCategoryId.value),
);

function onKey(key: KeypadKey) {
  paymentAmount.value = applyKeypadKey(paymentAmount.value, key);
}

function pickAccount(id: string) {
  trigger('selection');
  selectedAccountId.value = id;
  isPickingAccount.value = false;
}

function submit() {
  if (!canSubmit.value || !selectedAccountId.value) return;
  emit('confirm', {
    debts: scoped.value,
    amount: paymentAmount.value,
    accountId: selectedAccountId.value,
    excessCategoryId: isOverpayment.value && !isWork.value ? excessCategoryId.value : undefined,
    settleWithWork: isWork.value,
    workNote: isWork.value ? workNote.value.trim() || undefined : undefined,
    workCategoryId: isWork.value ? (workCategoryId.value ?? undefined) : undefined,
  });
}
</script>

<template>
  <UOverlay
    :model-value="modelValue"
    :title="question"
    desktop="dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div data-testid="settle-sheet" class="flex flex-col gap-2.5">
      <div v-if="currencies.length > 1" class="flex justify-center">
        <UTabs v-model="currency" :items="currencyTabs" size="sm" data-testid="settle-currency" />
      </div>

      <KeypadAmountInput
        v-model="paymentAmount"
        :currency="currency"
        :currency-symbol="currencySymbol"
        :autofocus="modelValue"
        :keypad="!isDesktop"
        label="Сумма"
      />

      <p
        data-testid="settle-hint"
        class="min-h-5 text-center text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
      >
        {{ hint }}
      </p>

      <WorkOffField
        v-if="isWork"
        v-model:note="workNote"
        v-model:category-id="workCategoryId"
        :direction="direction"
        :categories="workCategories"
      />

      <template v-else>
        <button
          v-if="accountName"
          type="button"
          data-testid="settle-account"
          :aria-expanded="isPickingAccount"
          class="mx-auto rounded-lg px-2 py-1 text-caption text-text-secondary-light transition-colors hover:text-text-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-secondary-dark dark:hover:text-text-primary-dark"
          @click="isPickingAccount = !isPickingAccount"
        >
          {{ direction === 'given' ? 'на счёт' : 'со счёта' }}
          <span class="font-semibold text-text-primary-light dark:text-text-primary-dark">
            {{ accountName }} ›
          </span>
        </button>
        <AccountSelector
          v-if="isPickingAccount"
          :accounts="accounts"
          :selected-id="selectedAccountId"
          @select="pickAccount"
        />
      </template>

      <p v-if="!selectedAccountId" class="text-center text-caption text-warning">
        Сначала заведите счёт
      </p>

      <AmountKeypad v-if="!isDesktop" class="mt-1" @press="onKey" />

      <UButton
        variant="primary"
        size="xl"
        full-width
        class="mt-1"
        data-testid="settle-submit"
        :disabled="!canSubmit"
        @click="submit"
      >
        {{ submitLabel }}
      </UButton>
    </div>
  </UOverlay>
</template>
