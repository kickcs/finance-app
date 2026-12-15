<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Лоадер создаём в module scope, чтобы он не захватывал setup компонента.
const SetBudgetSheet = lazyComponent(() => import('@/features/set-budget/ui/SetBudgetSheet.vue'));
</script>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted, useTemplateRef } from 'vue';
import { useRoute } from 'vue-router';
import { useQueryClient } from '@tanstack/vue-query';
import { AppHeader } from '@/widgets/header';
import {
  AnalyticsSummaryCard,
  AnalyticsBudgetRow,
  CategoryBreakdown,
  TrendsSection,
  SpendingPaceChart,
  type DonutSegment,
} from '@/widgets/analytics';
import { PageContainer, UCard, EmptyState, UIcon } from '@/shared/ui';
import { useDailyStats, transactionQueryKeys } from '@/entities/transaction';
import { useBudget, elapsedShare } from '@/entities/budget';
import { useAccounts } from '@/entities/account';
import { hasCryptoBalances, useBalanceValuation } from '@/entities/crypto';
import { toLocalISODate } from '@/shared/lib/date';
import {
  PeriodBar,
  AccountFilterSheet,
  useAnalyticsFilters,
  useConvertedAnalytics,
  usePeriodNavigation,
  mapCategoryStats,
  type PeriodScale,
} from '@/features/analytics-filters';
// Не из barrel'а: он тянет SetBudgetSheet, а шторка грузится лениво ниже.
import { useBudgetSheet } from '@/features/set-budget/model/useBudgetSheet';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { useFinancialPeriod } from '@/shared/lib/hooks/useFinancialPeriod';
import { useHaptics } from '@/shared/lib/haptics/haptics';

const route = useRoute();
const queryClient = useQueryClient();
const { userId } = useCurrentUser();
const { currency } = useUserCurrency();
const { trigger } = useHaptics();

// --- Period navigation ---
const {
  scale,
  offset,
  dateRange,
  comparisonDateRange,
  label,
  sublabel,
  isCurrentPeriod,
  canGoNext,
  canGoPrev,
  daysInPeriod,
  setScale,
  next,
  prev,
  goToday,
} = usePeriodNavigation();

// --- Account filters ---
const { filters, toggleAccount, clearAccountFilters } = useAnalyticsFilters();

const { accounts } = useAccounts(userId);

const accountChips = computed(() =>
  accounts.value.map((acc) => ({
    id: acc.id,
    name: acc.name,
    icon: acc.icon,
    color: acc.color,
  })),
);

const showAccountFilter = computed(() => accountChips.value.length > 1);
const isAccountSheetOpen = ref(false);

// --- Main analytics data ---
const startDateStr = computed(() => dateRange.value.startDate);
const endDateStr = computed(() => dateRange.value.endDate);

const analyticsOptions = {
  startDate: startDateStr,
  endDate: endDateStr,
  accountIds: computed(() => filters.value.selectedAccountIds),
};

const {
  convertedIncome,
  convertedExpense,
  savingsRate,
  categoryBreakdown,
  convertAmount,
  isIncomplete,
  isLoading: analyticsLoading,
  isFetching: analyticsFetching,
} = useConvertedAnalytics(analyticsOptions, currency);

// --- Comparison data (previous period) ---
const {
  convertedExpense: prevExpense,
  convertedIncome: prevIncome,
  savingsRate: prevSavingsRate,
  isLoading: prevLoading,
} = useConvertedAnalytics(
  {
    startDate: computed(() => comparisonDateRange.value.startDate),
    endDate: computed(() => comparisonDateRange.value.endDate),
    accountIds: computed(() => filters.value.selectedAccountIds),
  },
  currency,
);

const comparisonPercent = computed(() => {
  if (prevLoading.value || prevExpense.value === 0) return undefined;
  const diff = convertedExpense.value - prevExpense.value;
  return (diff / prevExpense.value) * 100;
});

// --- Available balance ---
const availableBalances = computed(() => {
  const selectedIds = filters.value.selectedAccountIds;
  const filtered =
    selectedIds.length > 0
      ? accounts.value.filter((a) => selectedIds.includes(a.id))
      : accounts.value.filter((a) => a.type === 'basic');
  return filtered.flatMap((a) => a.balances);
});
const { valueOf } = useBalanceValuation(userId, currency, () =>
  hasCryptoBalances(availableBalances.value),
);
const availableSummary = computed(() => valueOf(availableBalances.value));
const availableBalance = computed(() => availableSummary.value.total);
// Неполон и итог операций за период, и остаток, если у части криптовалюты нет курса.
const showIncomplete = computed(
  () => isIncomplete.value || availableSummary.value.missingRates.length > 0,
);

// --- Spending Pace (Month scale only, for viewed month) ---
const { daysRemaining: financialDaysRemaining, totalDays: financialTotalDays } =
  useFinancialPeriod();
const budgetQuery = useBudget(userId);
const { budget, isLoading: budgetLoading, isSaving: budgetSaving } = budgetQuery;

const showPace = computed(() => scale.value === 'month' && (!!budget.value || budgetLoading.value));

/**
 * План считается от всего периода: у текущего месяца `dateRange` кончается
 * сегодняшним днём, и `daysInPeriod` — это прошедшие дни, а не длина месяца.
 */
const paceTotalDays = computed(() =>
  scale.value === 'month' && isCurrentPeriod.value ? financialTotalDays.value : daysInPeriod.value,
);

const paceTodayIndex = computed(() => {
  if (!isCurrentPeriod.value) return daysInPeriod.value;
  const start = new Date(dateRange.value.startDate + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = today.getTime() - start.getTime();
  return Math.max(0, Math.round(diff / (1000 * 60 * 60 * 24)));
});

const { entries: paceRaw, isLoading: paceStatsLoading } = useDailyStats({
  startDate: computed(() => (showPace.value ? startDateStr.value : null)),
  endDate: computed(() => (showPace.value ? endDateStr.value : null)),
  accountIds: computed(() => filters.value.selectedAccountIds),
  groupBy: 'day',
});

const paceLoading = computed(() => paceStatsLoading.value || budgetLoading.value);

function convertExpenseByCurrency(byCurrency: Record<string, number>): number {
  return Object.entries(byCurrency).reduce((sum, [c, a]) => sum + convertAmount(a, c), 0);
}

const paceBudgetAmount = computed(() => {
  if (!budget.value) return 0;
  const { amount, currency: budgetCurrency } = budget.value.budget;
  if (budgetCurrency === currency.value) return amount;
  return convertAmount(amount, budgetCurrency);
});

const paceEntries = computed(() => {
  if (paceRaw.value.length === 0) return [];

  const amount = paceBudgetAmount.value;
  const days = paceTotalDays.value;
  // У прошлого периода индекс «сегодня» равен его длине — цикл заходил на день за концом.
  const lastIdx = Math.min(paceTodayIndex.value, days - 1);

  const expenseMap = new Map<string, number>();
  for (const e of paceRaw.value) {
    expenseMap.set(e.date, convertExpenseByCurrency(e.expense_by_currency));
  }

  let cum = 0;
  const result: { day: number; actual: number; ideal: number; date: string }[] = [];
  const start = new Date(dateRange.value.startDate + 'T00:00:00');

  for (let i = 0; i <= lastIdx; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const ds = toLocalISODate(d);
    cum += expenseMap.get(ds) ?? 0;
    result.push({
      day: i + 1,
      actual: cum,
      ideal: amount > 0 ? amount * elapsedShare(i + 1, days) : 0,
      date: ds,
    });
  }

  return result;
});

// --- Conditional widget visibility ---
const showTrendsChart = computed(() => scale.value !== 'day');

/** Бюджет относится к месяцу — на дне и годе полоса считалась бы не от того периода. */
const summaryBudgetAmount = computed(() =>
  scale.value === 'month' && paceBudgetAmount.value > 0 ? paceBudgetAmount.value : undefined,
);

/** Доля периода к концу сегодняшнего дня — та же, что у точки «сегодня» на графике темпа. */
const summaryElapsedShare = computed(() =>
  elapsedShare(paceTodayIndex.value + 1, paceTotalDays.value),
);

/**
 * Остаток дней считается по показанному периоду, а не по финансовому месяцу:
 * прежде карточка с этим числом рисовалась только на масштабе «Месяц», теперь
 * она общая, и на «Дне»/«Годе» месячный остаток давал бы «осталось 20 дн.»
 * поверх однодневного периода.
 */
const summaryDaysRemaining = computed(() => {
  if (!isCurrentPeriod.value) return daysInPeriod.value;
  if (scale.value === 'month') return financialDaysRemaining.value;
  return Math.max(0, daysInPeriod.value - paceTodayIndex.value - 1);
});

// --- Budget sheet ---
// Бюджет задаётся на текущий финансовый месяц — на прошлых и на других масштабах строки нет.
const showBudgetRow = computed(
  () => scale.value === 'month' && isCurrentPeriod.value && !budgetLoading.value,
);

const {
  isOpen: isBudgetSheetOpen,
  isOverride: isBudgetOverride,
  open: openBudgetSheet,
  save: saveBudget,
  reset: resetBudget,
} = useBudgetSheet(budgetQuery);

// Чанк шторки грузится по первому тапу; дальше она остаётся смонтированной,
// иначе v-if срезал бы анимацию закрытия.
const budgetSheetMounted = ref(false);

/**
 * «Как в прошлом месяце»: расход прошлого периода страница уже грузит для
 * сравнения. С фильтром по счетам он неполный, и подсказка соврала бы.
 */
const budgetSuggestion = computed(() =>
  showBudgetRow.value &&
  filters.value.selectedAccountIds.length === 0 &&
  !prevLoading.value &&
  prevExpense.value > 0
    ? prevExpense.value
    : undefined,
);

function handleEditBudget() {
  budgetSheetMounted.value = true;
  openBudgetSheet();
}

// --- Categories ---
const categoryType = ref<'expense' | 'income'>('expense');

const categoryStats = computed(() =>
  mapCategoryStats(categoryBreakdown.value, categoryType.value, convertAmount),
);

const donutTotal = computed(() => categoryStats.value.reduce((sum, s) => sum + s.amount, 0));

const donutSegments = computed<DonutSegment[]>(() =>
  categoryStats.value.map((s) => ({
    id: s.id,
    value: s.amount,
    percent: s.percent,
    color: s.color,
    label: s.name,
    icon: s.icon,
  })),
);

// --- Trends chart ---
const groupBy = computed<'day' | 'week' | 'month'>(() => {
  if (scale.value === 'year') return 'month';
  const days = daysInPeriod.value;
  if (days <= 31) return 'day';
  if (days <= 90) return 'week';
  return 'month';
});

const { entries: dailyEntries, isLoading: dailyLoading } = useDailyStats({
  startDate: computed(() => (showTrendsChart.value ? startDateStr.value : null)),
  endDate: computed(() => (showTrendsChart.value ? endDateStr.value : null)),
  accountIds: computed(() => filters.value.selectedAccountIds),
  groupBy,
});

const chartEntries = computed(() =>
  dailyEntries.value.map((e) => ({
    date: e.date,
    expense: convertExpenseByCurrency(e.expense_by_currency),
  })),
);

// --- Period comparison ---
const noPrevData = computed(() => prevIncome.value === 0 && prevExpense.value === 0);

// --- Empty state ---
const hasNoData = computed(
  () => convertedIncome.value === 0 && convertedExpense.value === 0 && !analyticsLoading.value,
);

// --- Transition ---
const transitionName = ref<'slide-left' | 'slide-right' | 'fade'>('fade');
const transitionKey = computed(() => `${scale.value}-${offset.value}`);

function handlePrev() {
  transitionName.value = 'slide-left';
  prev();
}

function handleNext() {
  transitionName.value = 'slide-right';
  next();
}

function handleToday() {
  transitionName.value = 'slide-right';
  goToday();
}

function handleScaleChange(value: PeriodScale) {
  transitionName.value = 'fade';
  setScale(value);
}

// --- Full-page swipe ---
const swipeContent = useTemplateRef<HTMLElement>('swipeContent');
let swipeStartX = 0;
let swipeStartY = 0;
let swipeIsHorizontal: boolean | null = null;

const SWIPE_THRESHOLD = 50;

function onSwipeTouchStart(e: TouchEvent) {
  swipeStartX = e.touches[0].clientX;
  swipeStartY = e.touches[0].clientY;
  swipeIsHorizontal = null;
}

function onSwipeTouchMove(e: TouchEvent) {
  // Направление уже признано вертикальным — жест отдан скроллу, считать дельты незачем.
  if (swipeIsHorizontal === false) return;

  const dx = e.touches[0].clientX - swipeStartX;
  const dy = e.touches[0].clientY - swipeStartY;

  if (swipeIsHorizontal === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
    swipeIsHorizontal = Math.abs(dx) > Math.abs(dy);
  }

  // Only prevent default scroll when clearly horizontal
  if (swipeIsHorizontal) {
    e.preventDefault();
  }
}

function onSwipeTouchEnd(e: TouchEvent) {
  if (!swipeIsHorizontal) return;

  const dx = e.changedTouches[0].clientX - swipeStartX;

  if (Math.abs(dx) >= SWIPE_THRESHOLD) {
    if (dx < 0) {
      // Swipe left → previous period
      trigger('light');
      handlePrev();
    } else if (dx > 0 && canGoNext.value) {
      // Swipe right → next period
      trigger('light');
      handleNext();
    } else if (dx > 0 && !canGoNext.value) {
      trigger('warning');
    }
  }

  swipeIsHorizontal = null;
}

onMounted(() => {
  swipeContent.value?.addEventListener('touchmove', onSwipeTouchMove, { passive: false });
});

onUnmounted(() => {
  swipeContent.value?.removeEventListener('touchmove', onSwipeTouchMove);
});

// --- Prefetch adjacent periods ---
watch([startDateStr, endDateStr, () => filters.value.selectedAccountIds.join(',')], () => {
  const accountIds = filters.value.selectedAccountIds;

  const prevRange = comparisonDateRange.value;
  if (prevRange.startDate && prevRange.endDate) {
    queryClient.prefetchQuery({
      queryKey: transactionQueryKeys.analyticsStats(
        prevRange.startDate,
        prevRange.endDate,
        accountIds,
      ),
    });
  }
});

// --- Read initial query param ---
onMounted(() => {
  const queryType = route.query.type as string | undefined;
  if (queryType === 'income') {
    categoryType.value = 'income';
  } else if (queryType === 'expense') {
    categoryType.value = 'expense';
  }
});
</script>

<template>
  <PageContainer class="relative bg-background-light dark:bg-background-dark">
    <template #header>
      <AppHeader title="Аналитика" />
    </template>

    <!--
      Сплошной фон вместо полупрозрачного с backdrop-blur: блюр пересчитывался
      каждый кадр скролла поверх меняющегося контента, а читается панель так же.
    -->
    <div
      class="sticky top-0 z-20 -mx-5 lg:-mx-8 px-5 lg:px-8 py-1.5 bg-background-light dark:bg-background-dark border-b border-border-light/50 dark:border-border-dark/50"
    >
      <PeriodBar
        :label="label"
        :sublabel="sublabel"
        :scale="scale"
        :can-go-next="canGoNext"
        :can-go-prev="canGoPrev"
        :is-current-period="isCurrentPeriod"
        :active-filter-count="filters.selectedAccountIds.length"
        :show-filter="showAccountFilter"
        @prev="handlePrev"
        @next="handleNext"
        @today="handleToday"
        @update:scale="handleScaleChange"
        @open-filter="isAccountSheetOpen = true"
      />
    </div>

    <!-- Content with swipe + slide transition -->
    <main
      ref="swipeContent"
      class="pt-3 pb-28 lg:pb-8"
      @touchstart="onSwipeTouchStart"
      @touchend="onSwipeTouchEnd"
    >
      <!-- Loading indicator for period navigation -->
      <Transition
        enter-active-class="transition-opacity duration-150"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-150"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div v-if="analyticsFetching && !analyticsLoading" class="flex justify-center py-1 mb-2">
          <div class="h-0.5 w-16 rounded-full bg-primary/40 overflow-hidden">
            <div class="period-loader h-full w-1/2 rounded-full bg-primary" />
          </div>
        </div>
      </Transition>

      <Transition :name="transitionName" mode="out-in">
        <div :key="transitionKey" class="space-y-3">
          <template v-if="hasNoData">
            <UCard variant="bordered" class="py-8">
              <EmptyState
                icon="trending_up"
                title="Нет транзакций"
                description="Нет данных за выбранный период"
              />
            </UCard>

            <!-- Без операций карточки сводки нет, а задать бюджет на текущий месяц всё равно нужно. -->
            <UCard v-if="showBudgetRow" padding="none" class="px-4 py-1">
              <AnalyticsBudgetRow :budget="budget?.budget ?? null" @edit="handleEditBudget" />
            </UCard>
          </template>

          <template v-else>
            <AnalyticsSummaryCard
              :income="convertedIncome"
              :expense="convertedExpense"
              :available-balance="availableBalance"
              :days-in-period="daysInPeriod"
              :days-remaining="summaryDaysRemaining"
              :elapsed-share="summaryElapsedShare"
              :currency="currency"
              :budget-amount="summaryBudgetAmount"
              :comparison-percent="comparisonPercent"
              :is-past-period="!isCurrentPeriod"
              :balance-label="
                filters.selectedAccountIds.length > 0 ? 'По выбранным счетам' : undefined
              "
              :loading="analyticsLoading"
            >
              <template v-if="showBudgetRow" #footer>
                <AnalyticsBudgetRow :budget="budget?.budget ?? null" @edit="handleEditBudget" />
              </template>
            </AnalyticsSummaryCard>

            <p
              v-if="showIncomplete"
              data-testid="analytics-incomplete"
              class="flex items-center gap-1.5 px-1 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
            >
              <UIcon name="info" size="xs" class="shrink-0" />
              Итог неполный: у части криптовалюты нет курса
            </p>

            <SpendingPaceChart
              v-if="showPace || paceLoading"
              :entries="paceEntries"
              :budget-amount="paceBudgetAmount"
              :total-days="paceTotalDays"
              :today-index="paceTodayIndex"
              :currency="currency"
              :loading="paceLoading"
            />

            <CategoryBreakdown
              :segments="donutSegments"
              :total="donutTotal"
              :currency="currency"
              :category-type="categoryType"
              :loading="analyticsLoading"
              @update:category-type="categoryType = $event"
            />

            <TrendsSection
              v-if="showTrendsChart"
              :entries="chartEntries"
              :group-by="groupBy"
              :current-expense="convertedExpense"
              :previous-expense="prevExpense"
              :current-income="convertedIncome"
              :previous-income="prevIncome"
              :current-savings-rate="savingsRate"
              :previous-savings-rate="prevSavingsRate"
              :currency="currency"
              :chart-loading="dailyLoading"
              :comparison-loading="prevLoading"
              :no-comparison-data="noPrevData"
            />
          </template>
        </div>
      </Transition>
    </main>

    <AccountFilterSheet
      :open="isAccountSheetOpen"
      :items="accountChips"
      :selected-ids="filters.selectedAccountIds"
      @update:open="isAccountSheetOpen = $event"
      @toggle="toggleAccount"
      @clear="clearAccountFilters"
    />

    <SetBudgetSheet
      v-if="budgetSheetMounted"
      v-model="isBudgetSheetOpen"
      :current-amount="budget?.budget?.amount"
      :is-override="isBudgetOverride"
      :is-saving="budgetSaving"
      :suggested-amount="budgetSuggestion"
      @save="saveBudget"
      @reset="resetBudget"
    />
  </PageContainer>
</template>

<style scoped>
/*
 * Свойства перечислены поимённо вместо `all`: анимируются только они, а `all`
 * заставляет браузер следить за каждым анимируемым свойством поддерева.
 * will-change живёт только на время перехода — постоянный хинт держал бы
 * лишний слой композитора на всё время жизни страницы.
 */
.slide-left-enter-active,
.slide-left-leave-active,
.slide-right-enter-active,
.slide-right-leave-active {
  transition:
    opacity 150ms ease-out,
    transform 150ms ease-out;
  will-change: opacity, transform;
}

.slide-left-enter-from {
  opacity: 0;
  transform: translateX(20px);
}

.slide-left-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}

.slide-right-enter-from {
  opacity: 0;
  transform: translateX(-20px);
}

.slide-right-leave-to {
  opacity: 0;
  transform: translateX(20px);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 150ms ease-out;
  will-change: opacity;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/*
 * Своё имя вместо `shimmer`: Vue переименовывает @keyframes в scoped-стилях,
 * поэтому класс `animate-[shimmer_…]` из шаблона попадал не в эти кадры, а в
 * глобальные, и полоска ехала не так, как здесь описано.
 */
@keyframes period-loader-sweep {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}

.period-loader {
  animation: period-loader-sweep 1s ease-in-out infinite;
  will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
  .period-loader {
    animation: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .slide-left-enter-active,
  .slide-left-leave-active,
  .slide-right-enter-active,
  .slide-right-leave-active,
  .fade-enter-active,
  .fade-leave-active {
    transition-duration: 1ms;
  }
}
</style>
