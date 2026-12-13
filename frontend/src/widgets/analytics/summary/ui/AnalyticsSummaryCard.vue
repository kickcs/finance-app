<script setup lang="ts">
import { computed } from 'vue';
import { UCard, UIcon, Skeleton } from '@/shared/ui';
import { paceZone, type PaceZone } from '@/entities/budget';
import { useCountUp } from '@/shared/lib/hooks/useCountUp';
import {
  formatCurrency,
  formatPercentage,
  formatPercentDelta,
  COMPACT_FORMAT,
  COMPACT_BARE_FORMAT,
} from '@/shared/lib/format/currency';

const props = defineProps<{
  income: number;
  expense: number;
  availableBalance: number;
  daysInPeriod: number;
  daysRemaining: number;
  /** Доля периода к концу сегодняшнего дня (0–1) — та же, что у графика «Темп расходов». */
  elapsedShare: number;
  currency: string;
  /** Бюджет периода в валюте пользователя для полосы; 0 или undefined — бюджет не задан. */
  budgetAmount?: number;
  /** Изменение расхода к прошлому периоду в процентах. */
  comparisonPercent?: number;
  isPastPeriod?: boolean;
  /** «По выбранным счетам» — когда доступный остаток посчитан не по всем счетам. */
  balanceLabel?: string;
  loading?: boolean;
}>();

/** `footer` — строка под чертой внизу карточки, у аналитики это «Бюджет на месяц». */
defineSlots<{ footer?: () => unknown }>();

const animated = useCountUp({
  income: () => props.income,
  expense: () => props.expense,
});

/**
 * Метрики в трёх колонках идут без символа валюты: он назван в заголовочной
 * сумме прямо над ними, а в узкой колонке отнимал бы место у самого числа.
 */
function formatBare(value: number): string {
  return formatCurrency(value, props.currency, COMPACT_BARE_FORMAT);
}

const balance = computed(() => animated.income.value - animated.expense.value);

const avgDailyExpense = computed(() =>
  props.daysInPeriod <= 0 ? 0 : props.expense / props.daysInPeriod,
);

const hasBudget = computed(() => !!props.budgetAmount && props.budgetAmount > 0);

/** Остаток бюджета; null — бюджета нет, и в день делится остаток на счетах. */
const budgetLeft = computed(() => (hasBudget.value ? props.budgetAmount! - props.expense : null));

const safeDaily = computed(() => {
  const pool = budgetLeft.value ?? props.availableBalance;
  return props.daysRemaining <= 0 ? pool : pool / props.daysRemaining;
});

/** Доля бюджета, которую уже съели расходы. Может быть больше 100. */
const spentPercent = computed(() =>
  hasBudget.value ? (props.expense / props.budgetAmount!) * 100 : 0,
);

/** План на сегодня в процентах бюджета. Завершённый период прошёл целиком. */
const elapsedPercent = computed(() => (props.isPastPeriod ? 100 : props.elapsedShare * 100));

/** Маркер плана имеет смысл только на незавершённом периоде с бюджетом. */
const showTodayMarker = computed(
  () => hasBudget.value && !props.isPastPeriod && elapsedPercent.value < 100,
);

/** Вердикт — тот же, что у графика «Темп расходов»: порознь полоса и подпись графика спорили. */
const paceStatus = computed<PaceZone>(() => {
  if (!hasBudget.value) return props.expense > props.income ? 'warning' : 'success';
  return paceZone(props.expense, (props.budgetAmount! * elapsedPercent.value) / 100);
});

const STATUS_STYLES = {
  success: { fill: 'bg-success', text: 'text-success' },
  warning: { fill: 'bg-warning', text: 'text-warning' },
  danger: { fill: 'bg-danger', text: 'text-danger' },
} as const;

/** Без бюджета полоса показывает расход относительно дохода. */
const fillPercent = computed(() => {
  if (hasBudget.value) return Math.min(100, spentPercent.value);
  const max = Math.max(props.income, props.expense, 1);
  return (props.expense / max) * 100;
});

const barCaption = computed(() => {
  if (hasBudget.value) {
    return `${formatPercentage(spentPercent.value, 0)} от ${formatCurrency(props.budgetAmount!, props.currency, COMPACT_FORMAT)}`;
  }
  return props.income > 0 ? 'расход к доходу' : 'расходы за период';
});

const isBudgetSpent = computed(() => budgetLeft.value !== null && budgetLeft.value <= 0);

const safeDailyTone = computed<PaceZone>(() => {
  if (isBudgetSpent.value) return 'danger';
  return safeDaily.value < avgDailyExpense.value ? 'warning' : 'success';
});

/**
 * Строка собирается целиком, а не по кускам в шаблоне: перенос строки между
 * интерполяцией и `<template>` печатался пробелом, и выходило «… UZS /день».
 * В последний день периода делить остаток «на день» уже не на что, поэтому
 * суффикс исчезает — иначе «можно тратить X/день» стояло под «последний день».
 */
const safeDailyCaption = computed(() => {
  if (isBudgetSpent.value) {
    const over = -budgetLeft.value!;
    return over > 0
      ? `Бюджет превышен на ${formatCurrency(over, props.currency, COMPACT_FORMAT)}`
      : 'Бюджет исчерпан';
  }

  const amount = formatCurrency(Math.max(0, safeDaily.value), props.currency, COMPACT_FORMAT);
  const perDay = props.daysRemaining > 0 ? `${amount}/день` : amount;
  // Под полосой место остатка дней занял маркер плана — число дней переезжает сюда.
  if (budgetLeft.value !== null) {
    const days = showTodayMarker.value ? ` ещё ${props.daysRemaining} дн.` : '';
    return `Можно потратить ${perDay}${days}`;
  }

  const scope = props.balanceLabel ? ` · ${props.balanceLabel.toLowerCase()}` : '';
  return `Можно потратить ${perDay}${scope}`;
});

const remainingCaption = computed(() => {
  if (props.isPastPeriod) return 'период завершён';
  if (props.daysRemaining <= 0) return 'последний день';
  return `осталось ${props.daysRemaining} дн.`;
});

const comparisonVisible = computed(() => props.comparisonPercent !== undefined);

/** Рост расходов — плохо, поэтому знак и цвет здесь развёрнуты против интуиции. */
const comparisonClass = computed(() =>
  (props.comparisonPercent ?? 0) > 0 ? 'text-danger bg-danger/10' : 'text-success bg-success/10',
);
</script>

<template>
  <UCard padding="md">
    <template v-if="loading">
      <div class="space-y-3">
        <Skeleton class="h-4 w-28 rounded" />
        <Skeleton class="h-8 w-48 rounded" />
        <Skeleton class="h-2 w-full rounded-full" />
        <div class="grid grid-cols-3 gap-2 pt-1">
          <Skeleton v-for="i in 3" :key="i" class="h-10 rounded" />
        </div>
      </div>
    </template>

    <template v-else>
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
          Расход за период
        </span>
        <span
          v-if="comparisonVisible"
          class="shrink-0 px-1.5 py-0.5 rounded-md text-caption-sm font-semibold leading-none"
          :class="comparisonClass"
        >
          {{ formatPercentDelta(comparisonPercent!, true) }}
        </span>
      </div>

      <p
        data-testid="summary-expense"
        class="mt-0.5 text-h2 font-bold tabular-nums text-text-primary-light dark:text-text-primary-dark truncate"
      >
        {{ formatCurrency(animated.expense.value, currency, COMPACT_FORMAT) }}
      </p>

      <!-- Полоса бюджета с маркером плана на сегодня: заливка левее маркера —
           идёте с запасом, правее — обгоняете план. Подпись маркера — в строке
           под полосой, плавающая «сегодня» налезала на подписи. -->
      <div class="mt-3">
        <div
          class="relative h-2 rounded-full bg-surface-light dark:bg-surface-dark overflow-hidden"
          role="progressbar"
          :aria-valuenow="Math.round(fillPercent)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="hasBudget ? 'Израсходовано от бюджета' : 'Расход относительно дохода'"
        >
          <div
            class="h-full rounded-full transition-[width] duration-500 ease-out"
            :class="STATUS_STYLES[paceStatus].fill"
            :style="{ width: `${fillPercent}%` }"
          />
        </div>

        <div v-if="showTodayMarker" class="relative h-0">
          <span
            data-testid="summary-plan-marker"
            class="absolute -top-3.5 w-px h-3.5 bg-text-primary-light dark:bg-text-primary-dark"
            :style="{ left: `${elapsedPercent}%` }"
            aria-hidden="true"
          />
        </div>

        <div
          class="mt-1.5 flex items-center justify-between gap-2 text-caption text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          <span class="truncate">{{ barCaption }}</span>
          <span
            v-if="showTodayMarker"
            data-testid="summary-plan-caption"
            class="shrink-0 flex items-center gap-1"
          >
            <span
              class="w-px h-2.5 bg-text-primary-light dark:bg-text-primary-dark"
              aria-hidden="true"
            />
            план на сегодня {{ formatPercentage(elapsedPercent, 0) }}
          </span>
          <span v-else class="shrink-0">{{ remainingCaption }}</span>
        </div>
      </div>

      <!-- Фиксированные колонки: в прежних карточках метка и сумма делили ширину
           в justify-between, и длинные значения рвали строку. -->
      <div
        class="mt-3 pt-3 grid grid-cols-3 gap-2 border-t border-border-light dark:border-border-dark"
      >
        <div class="min-w-0">
          <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">Доход</p>
          <p class="text-body-sm font-semibold text-success tabular-nums truncate">
            {{ formatBare(animated.income.value) }}
          </p>
        </div>

        <div class="min-w-0">
          <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">Баланс</p>
          <p
            class="text-body-sm font-semibold tabular-nums truncate"
            :class="
              balance >= 0 ? 'text-text-primary-light dark:text-text-primary-dark' : 'text-danger'
            "
          >
            {{ formatBare(balance) }}
          </p>
        </div>

        <div class="min-w-0">
          <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">В день</p>
          <p
            class="text-body-sm font-semibold text-text-primary-light dark:text-text-primary-dark tabular-nums truncate"
          >
            {{ formatBare(avgDailyExpense) }}
          </p>
        </div>
      </div>

      <!-- Самое действенное число периода: сколько можно тратить в день и не выйти
           за бюджет, а без бюджета — не уйти в минус. -->
      <div
        v-if="!isPastPeriod"
        data-testid="summary-safe-daily"
        class="mt-2.5 flex items-center gap-1.5 text-caption"
        :class="STATUS_STYLES[safeDailyTone].text"
      >
        <UIcon :name="safeDailyTone === 'success' ? 'check_circle' : 'warning'" size="xs" />
        <span class="min-w-0 truncate">{{ safeDailyCaption }}</span>
      </div>

      <div
        v-if="$slots.footer"
        class="mt-3 pt-2 -mb-2 border-t border-border-light dark:border-border-dark"
      >
        <slot name="footer" />
      </div>
    </template>
  </UCard>
</template>
