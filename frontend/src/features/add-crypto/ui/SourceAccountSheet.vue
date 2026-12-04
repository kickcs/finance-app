<script setup lang="ts">
import { computed } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon } from '@/shared/ui/icon';
import type { AccountWithBalances } from '@/entities/account';
import { formatCoinQuantityExact } from '@/entities/crypto';
import {
  formatCurrency,
  getCurrencySymbol,
  isFiatCurrencyCode,
} from '@/shared/lib/format/currency';

/**
 * Откуда ушли деньги: строка на каждый баланс счёта. У многовалютного счёта валюта — часть
 * выбора, иначе непонятно, что списывать.
 */
const props = defineProps<{
  open: boolean;
  accounts: AccountWithBalances[];
  selectedAccountId: string | null;
  selectedCurrency: string | null;
  /** Только балансы в этой валюте: сумма из уведомления, сменить можно лишь счёт. */
  onlyCurrency?: string | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  select: [accountId: string, currency: string];
}>();

const rows = computed(() =>
  props.accounts.flatMap((account) =>
    account.balances
      .filter((balance) => !props.onlyCurrency || balance.currency === props.onlyCurrency)
      .map((balance) => ({
        key: `${account.id}:${balance.currency}`,
        account,
        balance,
        multi: account.balances.length > 1,
      })),
  ),
);

function amountOf(balance: number, currency: string) {
  // Криптовалюта компактно: 8 знаков в узкой колонке справа съели бы имя счёта.
  return formatCurrency(balance, currency, { compact: !isFiatCurrencyCode(currency) });
}

/** Точный остаток криптовалюты — во всплывающей подсказке к компактному. */
function exactOf(balance: number, currency: string) {
  if (isFiatCurrencyCode(currency)) return undefined;
  return formatCoinQuantityExact(balance, getCurrencySymbol(currency));
}

function pick(accountId: string, currency: string) {
  emit('select', accountId, currency);
  emit('update:open', false);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Откуда ушли деньги"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <p
      v-if="rows.length === 0"
      class="py-8 text-center text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
    >
      Нет счетов
    </p>
    <button
      v-for="row in rows"
      :key="row.key"
      type="button"
      class="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark"
      :data-testid="`source-option-${row.key}`"
      @click="pick(row.account.id, row.balance.currency)"
    >
      <span
        aria-hidden="true"
        class="size-3 shrink-0 rounded-full"
        :style="{ backgroundColor: row.account.color }"
      />
      <span
        class="min-w-0 flex-1 truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark"
      >
        {{ row.account.name }}
      </span>
      <span
        class="shrink-0 text-xs tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
        :title="exactOf(row.balance.balance, row.balance.currency)"
      >
        {{ amountOf(row.balance.balance, row.balance.currency) }}
      </span>
      <UIcon
        v-if="
          row.account.id === selectedAccountId &&
          (!row.multi || row.balance.currency === selectedCurrency)
        "
        name="check"
        size="sm"
        class="shrink-0 text-primary"
      />
    </button>
  </UOverlay>
</template>
