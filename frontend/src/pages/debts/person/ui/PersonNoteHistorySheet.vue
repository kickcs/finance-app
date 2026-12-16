<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon } from '@/shared/ui/icon';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import type { AccountWithBalances } from '@/entities/account';
import {
  foldWorkOffRecords,
  getDebtTitle,
  useDebtsTransactions,
  type CurrencySum,
  type Debt,
} from '@/entities/debt';
import { formatMasked } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';

/** Платежи по долгам человека (и закрытым), новые сверху, и вход в закрытые. */
const props = defineProps<{
  modelValue: boolean;
  debts: Debt[];
  accounts: AccountWithBalances[];
  closedCount: number;
  closedTotal: CurrencySum[];
  hidden: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  'open-closed': [];
}>();

// useQueries заводит запрос на каждый долг и выключенным, а с закрытыми их десятки —
// до первого открытия шторки не заводим вовсе, иначе они рождаются посреди морфа.
const wasOpened = ref(props.modelValue);
watch(
  () => props.modelValue,
  (open) => open && (wasOpened.value = true),
);

// Записи грузим только открытой шторкой: у человека бывает десяток долгов.
const { transactions, isLoading } = useDebtsTransactions(
  () => (wasOpened.value ? props.debts.map((d) => d.id) : []),
  () => props.modelValue,
);

const records = computed(() => {
  const byId = new Map(props.debts.map((d) => [d.id, d]));
  return props.debts
    .flatMap((debt) =>
      foldWorkOffRecords(
        transactions.value.filter((t) => t.debt_id === debt.id),
        debt.transaction_id,
      ).map((record) => ({ ...record, debt: byId.get(debt.id)! })),
    )
    .sort(
      (a, b) =>
        new Date(b.transaction.date || b.transaction.created_at).getTime() -
        new Date(a.transaction.date || a.transaction.created_at).getTime(),
    );
});

const accountName = (id: string | null) => props.accounts.find((a) => a.id === id)?.name ?? null;

// Описание записи не показываем: в нём настоящее имя, а у приватного долга оно скрыто.
const recordLabel = (byWork: boolean) => (byWork ? 'Отработка' : 'Платёж');

const money = (amount: number, currency: string | null) =>
  formatMasked(amount, currency || DEFAULT_CURRENCY, props.hidden);

const closedSum = computed(() =>
  props.closedTotal.map((c) => money(c.amount, c.currency)).join(' + '),
);

function openClosed() {
  emit('update:modelValue', false);
  emit('open-closed');
}
</script>

<template>
  <UOverlay
    :model-value="modelValue"
    title="История"
    desktop="dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div data-testid="person-note-history" class="space-y-3">
      <div v-if="isLoading" class="space-y-2">
        <Skeleton v-for="i in 3" :key="i" class="h-12 rounded-xl" />
      </div>

      <p
        v-else-if="records.length === 0"
        class="py-4 text-center text-body-sm text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        Платежей пока не было
      </p>

      <ul v-else class="divide-y divide-border-light dark:divide-border-dark">
        <li
          v-for="{ transaction: tx, byWork, debt } in records"
          :key="tx.id"
          data-testid="person-note-history-row"
          class="flex items-start gap-3 py-2.5"
        >
          <span class="min-w-0 flex-1">
            <span
              class="block truncate text-body-sm text-text-primary-light dark:text-text-primary-dark"
            >
              {{ recordLabel(byWork) }}
            </span>
            <span
              class="block truncate text-caption text-text-tertiary-light dark:text-text-tertiary-dark"
            >
              {{ formatDate(tx.date || tx.created_at, { format: 'short' }) }} ·
              {{ getDebtTitle(debt) }}
              <template v-if="!byWork && accountName(tx.account_id)">
                · {{ accountName(tx.account_id) }}
              </template>
            </span>
          </span>
          <span
            class="shrink-0 text-body-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
          >
            {{ money(tx.amount, tx.currency) }}
          </span>
        </li>
      </ul>

      <button
        v-if="closedCount > 0"
        type="button"
        data-testid="person-note-closed"
        class="flex w-full items-center justify-between gap-3 rounded-xl bg-surface-light px-3 py-3 text-left text-body-sm text-text-primary-light transition-colors hover:bg-surface-light/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-surface-dark dark:text-text-primary-dark dark:hover:bg-surface-dark/70"
        @click="openClosed"
      >
        <span class="min-w-0 truncate">
          Закрытые долги, {{ closedCount }}
          <span class="text-text-tertiary-light dark:text-text-tertiary-dark">
            — {{ closedSum }}
          </span>
        </span>
        <UIcon
          name="chevron_right"
          size="sm"
          class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
        />
      </button>
    </div>
  </UOverlay>
</template>
