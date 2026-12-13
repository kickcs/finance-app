import { computed } from 'vue';
import { useTimestamp } from '@vueuse/core';
import { useAccounts, type AccountWithBalances } from '@/entities/account';
import { describeTotalBalance, hasCryptoBalances, useBalanceValuation } from '@/entities/crypto';
import { useRecentTransactions, useAnalyticsStats } from '@/entities/transaction';
import { useDebts } from '@/entities/debt';
import { useCategories } from '@/entities/category';
import { useBudget } from '@/entities/budget';
import { useUpcomingSubscriptions } from '@/entities/recurring-subscription';
import { useProfile } from '@/shared/api';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { toLocalISODate } from '@/shared/lib/date';
import { useFinancialPeriod } from '@/shared/lib/hooks/useFinancialPeriod';
import { useIsDesktop } from '@/shared/lib/platform';
import type { WidgetId } from '@/shared/api/database.types';
import { DEFAULT_WIDGET_ORDER, UPCOMING_SUBSCRIPTION_DAYS } from '@/shared/config/dashboard';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { sumConverted } from './sumConverted';

const MIN_DAYS_FOR_SPENDING_METRICS = 7;

export function useDashboardData() {
  const { user, userId } = useCurrentUser();
  const { profile, updateDashboardSettings } = useProfile(userId);
  const currency = computed(() => profile.value?.currency ?? DEFAULT_CURRENCY);

  const { accounts, isLoading: accountsLoading } = useAccounts(userId);
  // Бюджет и подписки остались только на десктопной главной: на телефоне их не запрашиваем.
  const isDesktop = useIsDesktop();
  const desktopUserId = computed(() => (isDesktop.value ? userId.value : null));
  const { debts, isLoading: debtsLoading } = useDebts(userId, { status: 'active' });
  // Отдаётся целиком: шторке бюджета нужен тот же хэндл, что и виджетам.
  const budgetQuery = useBudget(desktopUserId);
  const { expenseCategories, allCategories, getCategoryById } = useCategories(userId);
  const { transactions: recentTransactions, isLoading: recentTxLoading } = useRecentTransactions(
    userId,
    10,
  );
  const { upcoming: upcomingSubscriptions, isLoading: subscriptionsLoading } =
    useUpcomingSubscriptions(desktopUserId, UPCOMING_SUBSCRIPTION_DAYS);

  // Reactive timestamp — keeps day calculations and month boundaries fresh across midnight.
  // 5 min is plenty: only the day-rollover transition matters, not minute precision.
  // todayStartMs is a cached primitive so currentDate only re-emits when the calendar day
  // actually changes — prevents downstream (analytics, balance, daysElapsed) recomputing every tick.
  const timestamp = useTimestamp({ interval: 5 * 60_000 });
  const todayStartMs = computed(() => {
    const d = new Date(timestamp.value);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });
  const currentDate = computed(() => new Date(todayStartMs.value));

  // Current financial month analytics (respects financialMonthStartDay)
  const { currentBounds, daysRemaining } = useFinancialPeriod();

  const monthStart = computed(() => toLocalISODate(currentBounds.value.start));
  const monthEnd = computed(() => {
    const end = new Date(currentBounds.value.end);
    end.setDate(end.getDate() - 1);
    return toLocalISODate(end);
  });
  const {
    categoryBreakdown,
    expenseByCurrency,
    isLoading: analyticsLoading,
  } = useAnalyticsStats({
    startDate: monthStart,
    endDate: monthEnd,
  });

  const userName = computed(() => {
    const fullName = profile.value?.name || user?.value?.name;
    if (!fullName) return '';
    return fullName.split(' ')[0];
  });

  const dashboardSettings = computed(() => profile.value?.dashboard_settings ?? null);

  const widgetOrder = computed<WidgetId[]>(
    () => dashboardSettings.value?.widget_order ?? DEFAULT_WIDGET_ORDER,
  );

  const hiddenWidgets = computed<Set<WidgetId>>(
    () => new Set(dashboardSettings.value?.hidden_widgets ?? []),
  );

  function setWidgetHidden(id: WidgetId, hidden: boolean) {
    const settings = dashboardSettings.value;
    const next = new Set(settings?.hidden_widgets ?? []);
    if (hidden) next.add(id);
    else next.delete(id);
    return updateDashboardSettings({
      widget_order: settings?.widget_order ?? DEFAULT_WIDGET_ORDER,
      hidden_widgets: [...next],
      hidden_account_ids: settings?.hidden_account_ids ?? [],
    });
  }

  const hiddenAccountIds = computed<Set<string>>(
    () => new Set(dashboardSettings.value?.hidden_account_ids ?? []),
  );

  const visibleAccounts = computed(() =>
    accounts.value.filter((a) => !hiddenAccountIds.value.has(a.id)),
  );

  const hiddenAccountCount = computed(() => accounts.value.length - visibleAccounts.value.length);

  const visibleBalances = computed(() => visibleAccounts.value.flatMap((a) => a.balances));

  // Справочник крипты и виджет «Портфель» нужны только тем, у кого она есть на балансах.
  const hasCrypto = computed(() => hasCryptoBalances(accounts.value.flatMap((a) => a.balances)));
  const {
    valueOf,
    cryptoValueOf,
    convert,
    isLoading: valuationLoading,
  } = useBalanceValuation(userId, currency, hasCrypto);
  // Без крипты на месте виджета — приглашение. Пустой список (загрузка, ошибка, офлайн) ещё не значит
  // «крипты нет»: владелец увидел бы приглашение и крестиком спрятал бы свой виджет.
  const showPortfolioInvite = computed(
    () => !accountsLoading.value && accounts.value.length > 0 && !hasCrypto.value,
  );

  const balanceSummary = computed(() => valueOf(visibleBalances.value));
  const totalBalance = computed(() => balanceSummary.value.total);
  const totalBalanceNote = computed(() => describeTotalBalance(balanceSummary.value));

  const daysElapsedInMonth = computed(() => {
    const start = currentBounds.value.start;
    const today = currentDate.value;
    const diffMs = today.getTime() - start.getTime();
    return Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1);
  });

  // Show spending metrics only after the first week of the month (7+ days of data)
  const showSpendingMetrics = computed(
    () => daysElapsedInMonth.value >= MIN_DAYS_FOR_SPENDING_METRICS,
  );

  // Monthly expense converted to user's currency (multi-currency safe)
  const convertedMonthlyExpense = computed(() => sumConverted(expenseByCurrency.value, convert));

  // A) Average daily expense = convertedExpense / daysElapsed
  const avgDailyExpense = computed(() => {
    if (!showSpendingMetrics.value) return null;
    return convertedMonthlyExpense.value / daysElapsedInMonth.value;
  });

  // B) Safe daily balance = totalBalance (non-hidden accounts) / daysRemaining
  const safeDailyLimit = computed(() => {
    if (!showSpendingMetrics.value) return null;
    return totalBalance.value / daysRemaining.value;
  });

  const balanceLoading = computed(
    () => accountsLoading.value || valuationLoading.value || analyticsLoading.value,
  );

  const accountValue = (account: AccountWithBalances) => cryptoValueOf(account.balances);

  return {
    userId,
    currency,
    convert,
    userName,
    accounts,
    visibleAccounts,
    hiddenAccountCount,
    hasCrypto,
    showPortfolioInvite,
    debts,
    expenseCategories,
    allCategories,
    getCategoryById,
    recentTransactions,
    upcomingSubscriptions,
    totalBalance,
    totalBalanceNote,
    accountValue,
    categoryBreakdown,
    monthExpense: convertedMonthlyExpense,
    accountsLoading,
    debtsLoading,
    recentTxLoading,
    analyticsLoading,
    ratesLoading: valuationLoading,
    subscriptionsLoading,
    balanceLoading,
    widgetOrder,
    hiddenWidgets,
    setWidgetHidden,
    budgetQuery,
    avgDailyExpense,
    safeDailyLimit,
    daysRemainingInMonth: daysRemaining,
  };
}
