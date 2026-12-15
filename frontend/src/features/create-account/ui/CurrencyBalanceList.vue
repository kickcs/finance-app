<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Поиск по каталогу нужен редко — грузим его, только когда пользователь начал искать.
const CryptoCatalogResults = lazyComponent(() => import('./CryptoCatalogResults.vue'));
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { UInput, UButton, UIcon } from '@/shared/ui';
import { CURRENCIES } from '@/entities/currency';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import {
  getCurrencyLabel,
  getCurrencySymbol,
  isFiatCurrencyCode,
} from '@/shared/lib/format/currency';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import type { CurrencyBalance } from '../model/useCreateAccount';

const props = defineProps<{
  balances: CurrencyBalance[];
  label?: string;
  hint?: string;
}>();

const emit = defineEmits<{
  add: [currency: string];
  remove: [index: number];
  updateBalance: [index: number, balance: number];
  updateCurrency: [index: number, currency: string];
}>();

const CRYPTO_DECIMALS = 8;

const showCurrencyPicker = ref(false);
const query = ref('');

const usedCodes = computed(() => props.balances.map((b) => b.currency));

// Currencies not yet added
const availableCurrencies = computed(() => {
  const q = query.value.trim().toLowerCase();
  return CURRENCIES.filter(
    (c) =>
      !usedCodes.value.includes(c.code) &&
      (!q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)),
  );
});

// Тикеры уже стоящих на счёте криптовалют: без справочника строка показала бы ключ валюты.
const { userId } = useCurrentUser();
useCryptoCurrencies(userId, () => props.balances.some((b) => !isFiatCurrencyCode(b.currency)));

function addCurrency(code: string) {
  emit('add', code);
  closePicker();
}

function closePicker() {
  showCurrencyPicker.value = false;
  query.value = '';
}
</script>

<template>
  <div class="space-y-4">
    <div>
      <label class="block text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
        {{ label ?? $t('features.createAccount.defaultBalancesLabel') }}
      </label>
      <p v-if="hint" class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark mt-0.5">
        {{ hint }}
      </p>
    </div>

    <!-- Balance items -->
    <div class="space-y-3" data-testid="balance-list">
      <div
        v-for="(balance, index) in balances"
        :key="index"
        :data-testid="`balance-item-${index}`"
        class="flex items-stretch gap-2"
      >
        <!-- Currency selector - styled to match UInput, stretches to same height -->
        <div
          class="relative shrink-0 w-24 flex items-center rounded-xl bg-card-light dark:bg-card-dark border border-border-light dark:border-border-dark transition-all duration-200 focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-0"
        >
          <select
            :data-testid="`currency-select-${index}`"
            :value="balance.currency"
            class="w-full h-full pl-3 pr-8 appearance-none bg-transparent text-sm font-medium text-text-primary-light dark:text-text-primary-dark focus:outline-none"
            @change="$emit('updateCurrency', index, ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="curr in CURRENCIES"
              :key="curr.code"
              :value="curr.code"
              :disabled="balances.some((b, i) => i !== index && b.currency === curr.code)"
            >
              {{ curr.flag }} {{ curr.code }}
            </option>
            <option v-if="!isFiatCurrencyCode(balance.currency)" :value="balance.currency">
              {{ getCurrencyLabel(balance.currency) }}
            </option>
          </select>
          <UIcon
            name="expand_more"
            size="sm"
            class="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-text-tertiary-light dark:text-text-tertiary-dark"
          />
        </div>

        <!-- Balance input -->
        <div class="flex-1 min-w-0">
          <UInput
            :model-value="String(balance.balance)"
            placeholder="0"
            variant="currency"
            :suffix="getCurrencySymbol(balance.currency)"
            :max-decimals="isFiatCurrencyCode(balance.currency) ? undefined : CRYPTO_DECIMALS"
            @update:model-value="$emit('updateBalance', index, Number($event) || 0)"
          />
        </div>

        <!-- Remove button (only shown when multiple currencies) -->
        <button
          v-if="balances.length > 1"
          type="button"
          :data-testid="`remove-currency-${index}`"
          class="shrink-0 self-center p-2 rounded-lg hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
          @click="$emit('remove', index)"
        >
          <UIcon
            name="close"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
        </button>
      </div>
    </div>

    <!-- Add currency button: криптовалют в каталоге всегда больше, чем на счёте -->
    <div>
      <div v-if="!showCurrencyPicker">
        <UButton
          type="button"
          variant="ghost"
          size="sm"
          data-testid="add-currency-btn"
          @click="showCurrencyPicker = true"
        >
          <UIcon name="add" size="sm" class="mr-1" />
          {{ $t('features.createAccount.addCurrencyButton') }}
        </UButton>
      </div>

      <!-- Currency picker dropdown -->
      <div
        v-else
        data-testid="currency-picker"
        class="flex flex-wrap gap-2 p-3 bg-surface-light dark:bg-surface-dark rounded-xl"
      >
        <UInput
          v-model="query"
          data-testid="currency-search"
          variant="search"
          size="sm"
          :placeholder="$t('features.createAccount.currencySearchPlaceholder')"
        />
        <button
          v-for="currency in availableCurrencies"
          :key="currency.code"
          type="button"
          :data-testid="`pick-currency-${currency.code}`"
          class="flex items-center gap-2 px-3 py-2 rounded-lg bg-background-light dark:bg-background-dark hover:bg-primary/10 transition-colors text-sm"
          @click="addCurrency(currency.code)"
        >
          <span>{{ currency.flag }}</span>
          <span class="font-medium">{{ currency.code }}</span>
        </button>
        <button
          type="button"
          data-testid="cancel-currency-picker"
          class="px-3 py-2 text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
          @click="closePicker"
        >
          {{ $t('features.createAccount.cancelButton') }}
        </button>
        <CryptoCatalogResults
          v-if="query.trim().length >= 2"
          :query="query"
          :used-codes="usedCodes"
          @pick="addCurrency"
        />
      </div>
    </div>
  </div>
</template>
