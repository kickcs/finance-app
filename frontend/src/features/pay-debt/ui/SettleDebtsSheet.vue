<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UTabs } from '@/shared/ui/tabs';
import { AmountKeypad, KeypadAmountInput, useKeypadAmount } from '@/shared/ui/keypad';
import { AccountSelector, type AccountWithBalances } from '@/entities/account';
import {
  WorkOffField,
  sortDebtsOldestFirst,
  useDebtCategoryOptions,
  type Debt,
} from '@/entities/debt';
import { formatCurrency, getCurrencySymbol } from '@/shared/lib/format/currency';
import { pastVerb, toDative } from '@/shared/lib/format/personName';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { useIsDesktop } from '@/shared/lib/platform';
import { useHaptics } from '@/shared/lib/haptics';
import { buildPaymentHint } from '../model/paymentHint';
import type { SettleSheetMode } from '../model/useDebtSettleFlow';
import type { SettleRequest } from '../model/useSettleDebts';
import { useSettleForm } from '../model/useSettleForm';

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
  /** Черновик неудавшейся записи по этим же долгам — шторка открывается с ним. */
  draft?: SettleRequest | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  confirm: [payload: SettleRequest];
}>();

const isDesktop = useIsDesktop();
const { trigger } = useHaptics();

const currencies = computed(() => [
  ...new Set(sortDebtsOldestFirst(props.debts).map((d) => d.currency || DEFAULT_CURRENCY)),
]);
const currency = ref(DEFAULT_CURRENCY);
const currencyTabs = computed(() => currencies.value.map((c) => ({ id: c, label: c })));

/** Разные валюты одной суммой не гасятся — работаем с долгами выбранной. */
const currencyDebts = computed(() =>
  props.debts.filter((d) => (d.currency || DEFAULT_CURRENCY) === currency.value),
);
const total = computed(() => currencyDebts.value.reduce((sum, d) => sum + d.remaining_amount, 0));

const { excessCategories, workCategories } = useDebtCategoryOptions(() => props.direction);
const isWork = computed(() => props.mode === 'work');
const { paymentAmount, workNote, workCategoryId, excessCategoryId, isOverpayment, fill } =
  useSettleForm({
    total,
    direction: () => props.direction,
    excessCategories,
    byWork: isWork,
  });

const selectedAccountId = ref<string | null>(null);
const isPickingAccount = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    const draft = props.draft;
    currency.value = draft?.debts[0]?.currency || currencies.value[0] || DEFAULT_CURRENCY;
    fill(draft);
    selectedAccountId.value = draft?.account_id ?? props.accountId;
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

// Сумма одной валюты в другой ничего не значит — при смене валюты начинаем с нуля.
function selectCurrency(next: string) {
  currency.value = next;
  paymentAmount.value = 0;
}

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
    debts: currencyDebts.value,
    amount: paymentAmount.value,
    direction: props.direction,
    byWork: isWork.value,
  }),
);

const closesEverything = computed(() => paymentAmount.value >= total.value && total.value > 0);

const submitLabel = computed(() => {
  if (paymentAmount.value <= 0) return 'Записать';
  if (closesEverything.value)
    return currencyDebts.value.length > 1 ? 'Закрыть долги' : 'Закрыть долг';
  const amount = formatCurrency(paymentAmount.value, currency.value, { showSymbol: false });
  return `${isWork.value ? 'Засчитать' : 'Записать'} ${amount}`;
});

const canSubmit = computed(
  () =>
    paymentAmount.value > 0 &&
    !!selectedAccountId.value &&
    (!isOverpayment.value || isWork.value || !!excessCategoryId.value),
);

const { draft: keypadDraft, fractionDigits, press } = useKeypadAmount(paymentAmount, currency);

function pickAccount(id: string) {
  trigger('selection');
  selectedAccountId.value = id;
  isPickingAccount.value = false;
}

function submit() {
  if (!canSubmit.value || !selectedAccountId.value) return;
  const request: SettleRequest = {
    debts: currencyDebts.value,
    payment_amount: paymentAmount.value,
    account_id: selectedAccountId.value,
  };
  if (isWork.value) {
    request.settle_with_work = true;
    request.work_note = workNote.value.trim() || undefined;
    request.work_category_id = workCategoryId.value ?? undefined;
  } else if (isOverpayment.value) {
    request.excess_category_id = excessCategoryId.value;
  }
  emit('confirm', request);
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
        <UTabs
          :model-value="currency"
          :items="currencyTabs"
          size="sm"
          data-testid="settle-currency"
          @update:model-value="selectCurrency"
        />
      </div>

      <KeypadAmountInput
        v-model="paymentAmount"
        :currency="currency"
        :currency-symbol="currencySymbol"
        :autofocus="modelValue"
        :keypad="!isDesktop"
        :draft="keypadDraft"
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

      <AmountKeypad v-if="!isDesktop" class="mt-1" :decimal="fractionDigits > 0" @press="press" />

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
