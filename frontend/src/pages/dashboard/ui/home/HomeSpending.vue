<script setup lang="ts">
import { computed } from 'vue';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import {
  formatTransactionAmount,
  transactionAmountClass,
  transactionIcon,
  transactionTitle,
  type Transaction,
} from '@/entities/transaction';
import { getCategoryById as getStaticCategory } from '@/entities/category';
import { formatMasked, MASKED_AMOUNT } from '@/shared/lib/format/currency';
import { formatDate, formatRelativeDate } from '@/shared/lib/format/date';
import { cn } from '@/shared/lib/utils';
import HomeLine from './HomeLine.vue';
import { useDashboardContext } from '../../model/dashboardContext';
import { useTodayExpense } from '../../model/useTodayExpense';

const LIMIT = 3;

const {
  recentTransactions,
  recentTxLoading,
  analyticsLoading,
  ratesLoading,
  monthExpense,
  currency,
  convert,
  isHidden,
  getCategoryById,
  nav,
} = useDashboardContext();

const { todayExpense, isLoading: todayLoading } = useTodayExpense(convert);

const figuresLoading = computed(
  () => analyticsLoading.value || todayLoading.value || ratesLoading.value,
);

function formatFigure(amount: number): string {
  return formatMasked(amount, currency.value, isHidden.value, { showSymbol: false });
}

// Итоги стоят строками в той же колонке сумм, что и операции под ними: день главнее месяца.
const figures = computed(() => [
  {
    label: 'Потрачено сегодня',
    value: formatFigure(todayExpense.value),
    rowClass: 'text-body-lg',
    labelClass: 'text-text-secondary-light dark:text-text-secondary-dark',
    valueClass: 'font-semibold text-text-primary-light dark:text-text-primary-dark',
  },
  {
    label: 'За месяц',
    value: formatFigure(monthExpense.value),
    rowClass: 'text-body',
    labelClass: 'text-text-tertiary-light dark:text-text-tertiary-dark',
    valueClass: 'text-text-secondary-light dark:text-text-secondary-dark',
  },
]);

/** Время операции; не сегодняшней — с днём. Полночь значит «время не указано». */
function formatWhen(tx: Transaction): string {
  const date = new Date(tx.date);
  const hasTime = date.getHours() !== 0 || date.getMinutes() !== 0;
  if (!hasTime) return formatRelativeDate(date);
  const time = formatDate(date, { format: 'time' });
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday ? time : `${formatRelativeDate(date).toLowerCase()}, ${time}`;
}

function amount(tx: Transaction): string {
  if (isHidden.value) return MASKED_AMOUNT;
  const txCurrency = tx.currency || currency.value;
  return formatTransactionAmount(tx, {
    currency: currency.value,
    format: { showSymbol: txCurrency !== currency.value },
  });
}

const rows = computed(() =>
  recentTransactions.value.slice(0, LIMIT).map((tx) => {
    // Встроенные категории не лежат в списке пользователя — как и лента истории, берём их из справочника.
    const category = getCategoryById(tx.category_id) ?? getStaticCategory(tx.category_id);
    return {
      tx,
      title: transactionTitle(tx, category?.name),
      when: formatWhen(tx),
      amount: amount(tx),
      amountClass: transactionAmountClass(tx),
      // Черта в цвет категории — тот же цвет, что у иконки операции в истории.
      stripeColor: transactionIcon(tx, category).color,
    };
  }),
);
</script>

<template>
  <section aria-label="Траты и операции">
    <div v-if="figuresLoading" class="space-y-2 pl-4" aria-hidden="true">
      <Skeleton v-for="i in 2" :key="i" class="h-6 w-full rounded-md" />
    </div>
    <button
      v-else
      type="button"
      data-testid="home-spending"
      class="w-full block text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      @click="nav.toAnalytics('expense')"
    >
      <span
        v-for="figure in figures"
        :key="figure.label"
        :class="cn(figure.rowClass, 'flex items-baseline gap-2.5 py-0.5 pl-4 pr-1 leading-snug')"
      >
        <span :class="cn('flex-1 min-w-0 truncate', figure.labelClass)">
          {{ figure.label }}
        </span>
        <span :class="cn('shrink-0 tabular-nums whitespace-nowrap', figure.valueClass)">
          {{ figure.value }}
        </span>
      </span>
    </button>

    <div v-if="recentTxLoading" class="mt-4 space-y-3 pl-4" aria-hidden="true">
      <Skeleton v-for="i in LIMIT" :key="i" class="h-5 w-full rounded-md" />
    </div>

    <button
      v-else-if="rows.length === 0"
      type="button"
      class="mt-3 ml-4 text-body-sm font-medium text-primary"
      @click="nav.toNewTransaction()"
    >
      Добавить первую операцию
    </button>

    <template v-else>
      <ul data-testid="home-operations" class="mt-3">
        <HomeLine
          v-for="row in rows"
          :key="row.tx.id"
          :name="row.title"
          :meta="row.when"
          :amount="row.amount"
          :amount-class="row.amountClass"
          :stripe-color="row.stripeColor"
          @click="nav.toHistory"
        />
      </ul>
      <button
        type="button"
        data-testid="home-history-link"
        class="mt-2 ml-4 text-body-sm text-primary"
        @click="nav.toHistory"
      >
        Вся история
      </button>
    </template>
  </section>
</template>
