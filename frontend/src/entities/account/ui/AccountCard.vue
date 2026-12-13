<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { formatCurrency, isFiatCurrencyCode, COMPACT_FORMAT } from '@/shared/lib/format/currency';
import { CurrencyAmount } from '@/shared/ui/amount';
import { vSharedElement } from '@/shared/lib/view-transition';
import { getCurrencyByCode } from '@/entities/currency';
import { getAccountTypeLabel } from '../model/account-types';
import { getCreditCardState, isCreditCard } from '../model/creditCard';
import type { AccountWithBalances } from '../model/types';

const props = withDefaults(
  defineProps<{
    account: AccountWithBalances;
    showBalance?: boolean;
    compact?: boolean;
    hidden?: boolean;
    /** Стоимость счёта с криптовалютой в `valueCurrency`; `null` — курса нет, стоимость не показываем. */
    value?: number | null;
    valueCurrency?: string;
  }>(),
  {
    showBalance: true,
  },
);

defineEmits<{
  click: [];
}>();

const sharedId = computed(() => `account-${props.account.id}`);

// Format single balance for display
const formattedBalance = computed(() => {
  const balances = props.account.balances;
  if (!balances || balances.length === 0) return '0';
  const b = balances[0];
  return formatCurrency(b.balance, b.currency, COMPACT_FORMAT);
});

const hasCrypto = computed(
  () => props.account.balances?.some((b) => !isFiatCurrencyCode(b.currency)) ?? false,
);
const hasValue = computed(
  () => props.value !== null && props.value !== undefined && !!props.valueCurrency,
);

// В превью криптосчёта нули не нужны: «$0» рядом с биткоином читался как стоимость счёта.
// Криптовалюта идёт первой — ради неё счёт и открывают.
const cryptoBalances = computed(() => {
  const balances = props.account.balances ?? [];
  const crypto = balances.filter((b) => !isFiatCurrencyCode(b.currency));
  const fiat = balances.filter((b) => isFiatCurrencyCode(b.currency) && b.balance !== 0);
  const nonZeroCrypto = crypto.filter((b) => b.balance !== 0);
  return [...(nonZeroCrypto.length > 0 || fiat.length > 0 ? nonZeroCrypto : crypto), ...fiat];
});
const cryptoPreview = computed(() => cryptoBalances.value.slice(0, hasValue.value ? 1 : 2));
const cryptoMoreCount = computed(() => cryptoBalances.value.length - cryptoPreview.value.length);

// У кредитки правая колонка говорит про долг и доступный остаток, а не про
// «баланс»: минус в списке счетов иначе читается как ошибка ввода.
const isCard = computed(() => isCreditCard(props.account) && props.account.balances?.length === 1);
const cardBalance = computed(() => props.account.balances?.[0] ?? null);
const cardState = computed(() =>
  cardBalance.value ? getCreditCardState(props.account, cardBalance.value.balance) : null,
);
</script>

<template>
  <button
    :class="[
      'w-full min-w-0 flex items-center gap-3 rounded-xl transition-all duration-150',
      'bg-card-light dark:bg-card-dark',
      'border border-border-light dark:border-border-dark',
      'hover:bg-surface-light dark:hover:bg-surface-dark',
      'active:opacity-80',
      'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset',
      compact ? 'p-3' : 'p-4',
    ]"
    @click="$emit('click')"
  >
    <!-- Icon -->
    <div
      v-shared-element="{ id: sharedId, part: 'icon' }"
      class="shrink-0 w-10 h-10 rounded-lg flex items-center justify-center"
      :style="{
        backgroundColor: `${account.color}12`,
      }"
    >
      <UIcon :name="account.icon" size="md" :style="{ color: account.color }" />
    </div>

    <!-- Content -->
    <div class="flex-1 text-left min-w-0">
      <div class="flex items-center gap-1.5">
        <p
          v-shared-element="{ id: sharedId, part: 'title' }"
          class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate"
        >
          {{ account.name }}
        </p>
        <span
          v-if="account.balances?.length > 1"
          class="shrink-0 px-1.5 py-0.5 text-xs font-medium rounded bg-surface-light dark:bg-surface-dark text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ account.balances.length }}
        </span>
      </div>
      <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark truncate">
        {{ getAccountTypeLabel(account.type) }}
      </p>
    </div>

    <!-- Balance -->
    <div v-if="showBalance" class="text-right shrink-0 min-w-0 max-w-[42%] tabular-nums">
      <!-- Hidden -->
      <p
        v-if="hidden"
        class="font-semibold text-sm text-text-primary-light dark:text-text-primary-dark"
      >
        ••••
      </p>

      <!-- Crypto -->
      <div v-else-if="hasCrypto" data-testid="account-card-crypto" class="space-y-0.5">
        <p
          v-if="hasValue"
          class="font-semibold text-sm text-text-primary-light dark:text-text-primary-dark truncate"
        >
          {{ formatCurrency(value!, valueCurrency, COMPACT_FORMAT) }}
        </p>
        <div
          v-for="balance in cryptoPreview"
          :key="balance.currency"
          class="text-xs font-medium whitespace-nowrap"
          :class="
            hasValue
              ? 'text-text-tertiary-light dark:text-text-tertiary-dark'
              : 'text-text-primary-light dark:text-text-primary-dark'
          "
        >
          <CurrencyAmount
            v-if="!isFiatCurrencyCode(balance.currency)"
            :amount="balance.balance"
            :currency="balance.currency"
          />
          <template v-else>
            {{ getCurrencyByCode(balance.currency)?.flag ?? balance.currency }}
            {{ formatCurrency(balance.balance, balance.currency, COMPACT_FORMAT) }}
          </template>
        </div>
        <p
          v-if="cryptoMoreCount > 0"
          class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          +{{ cryptoMoreCount }} ещё
        </p>
      </div>

      <!-- Multi-currency -->
      <div v-else-if="account.balances?.length > 1" class="space-y-0.5">
        <div
          v-for="balance in account.balances.slice(0, 2)"
          :key="balance.currency"
          class="text-xs font-medium text-text-primary-light dark:text-text-primary-dark whitespace-nowrap"
        >
          {{ getCurrencyByCode(balance.currency)?.flag ?? balance.currency }}
          {{ formatCurrency(balance.balance, balance.currency, COMPACT_FORMAT) }}
        </div>
        <p
          v-if="account.balances.length > 2"
          class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          +{{ account.balances.length - 2 }} ещё
        </p>
      </div>

      <!-- Credit card -->
      <div
        v-else-if="isCard && cardState && cardBalance"
        data-testid="account-card-credit"
        class="space-y-0.5"
      >
        <p
          class="font-semibold text-sm truncate"
          :class="
            cardState.debt > 0
              ? 'text-danger'
              : 'text-text-primary-light dark:text-text-primary-dark'
          "
        >
          {{
            formatCurrency(
              cardState.debt > 0 ? -cardState.debt : cardBalance.balance,
              cardBalance.currency,
              COMPACT_FORMAT,
            )
          }}
        </p>
        <p
          v-if="typeof cardState.available === 'number'"
          class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark truncate"
        >
          доступно {{ formatCurrency(cardState.available, cardBalance.currency, COMPACT_FORMAT) }}
        </p>
      </div>

      <!-- Single currency -->
      <p
        v-else
        class="font-semibold text-sm text-text-primary-light dark:text-text-primary-dark truncate"
      >
        {{ formattedBalance }}
      </p>
    </div>

    <!-- Arrow -->
    <UIcon
      name="chevron_right"
      size="sm"
      class="shrink-0 -mr-1 text-text-tertiary-light dark:text-text-tertiary-dark"
    />
  </button>
</template>
