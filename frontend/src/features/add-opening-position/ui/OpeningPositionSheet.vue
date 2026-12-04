<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UInput } from '@/shared/ui/input';
import { DatePickerField } from '@/shared/ui/date-picker';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useAccounts } from '@/entities/account/api';
import AccountSelector from '@/entities/account/ui/AccountSelector.vue';
import CryptoCoinPicker from '@/entities/crypto/ui/CryptoCoinPicker.vue';
import { formatUsdPrice, type CryptoCurrency } from '@/entities/crypto';
import { useOpeningPositionForm } from '../model/useOpeningPositionForm';

const props = withDefaults(
  defineProps<{ modelValue: boolean; suggestedCurrencies?: CryptoCurrency[] }>(),
  { suggestedCurrencies: () => [] },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const { userId } = useCurrentUser();
const { accounts } = useAccounts(userId);
const {
  accountId,
  coin,
  amount,
  usdValue,
  date,
  isValid,
  isSubmitting,
  averagePrice,
  submit,
  reset,
} = useOpeningPositionForm(userId, accounts);

// Календарь портируется внутрь шторки: из портала на body тап читается как клик снаружи.
const overlayRef = ref<{ contentEl?: HTMLElement | null } | null>(null);
const datePortalTarget = computed<HTMLElement | null>(() => overlayRef.value?.contentEl ?? null);

watch(open, (isOpen) => {
  if (!isOpen) nextTick(reset);
});

async function handleSubmit() {
  if (await submit()) open.value = false;
}
</script>

<template>
  <UOverlay ref="overlayRef" v-model="open" title="Начальная позиция" fill>
    <template #action>
      <UButton
        type="button"
        variant="primary"
        size="sm"
        :loading="isSubmitting"
        :disabled="!isValid"
        data-testid="opening-position-submit"
        @click="handleSubmit"
      >
        Сохранить
      </UButton>
    </template>

    <div class="space-y-5" data-testid="opening-position-form">
      <p class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
        Криптовалюта, купленная до начала учёта. Баланс счёта вырастет, а в доходы она не попадёт.
      </p>

      <AccountSelector
        v-if="accounts.length"
        label="Счёт"
        :accounts="accounts"
        :selected-id="accountId"
        @select="accountId = $event"
      />

      <CryptoCoinPicker v-model="coin" :suggestions="suggestedCurrencies" />

      <UInput
        v-model="amount"
        label="Количество"
        placeholder="0"
        variant="currency"
        :max-decimals="8"
        :suffix="coin?.symbol"
        data-testid="opening-position-amount"
      />

      <div class="space-y-1.5">
        <UInput
          v-model="usdValue"
          label="Уплачено, необязательно"
          placeholder="0"
          variant="currency"
          suffix="$"
          data-testid="opening-position-usd"
        />
        <p
          class="ml-0.5 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
          data-testid="opening-position-hint"
        >
          <template v-if="averagePrice !== null">
            Средняя цена — {{ formatUsdPrice(averagePrice) }} за {{ coin?.symbol ?? 'монету' }}
          </template>
          <template v-else>Без суммы позицию оценят по сегодняшнему курсу</template>
        </p>
      </div>

      <div class="flex w-full flex-col gap-1.5">
        <span
          class="ml-0.5 text-xs font-medium text-text-secondary-light dark:text-text-secondary-dark"
        >
          Дата покупки
        </span>
        <DatePickerField
          :model-value="date"
          aria-label="Дата покупки"
          :portal-to="datePortalTarget"
          @update:model-value="(value: string | null) => value && (date = value)"
        />
      </div>
    </div>
  </UOverlay>
</template>
