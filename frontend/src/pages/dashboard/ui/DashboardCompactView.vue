<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import type { WidgetId } from '@/shared/api/database.types';
import { PullToRefresh } from '@/shared/ui';
import { useDashboardContext } from '../model/dashboardContext';
import CompactBalanceCard from './compact/CompactBalanceCard.vue';
import CompactStatsRow from './compact/CompactStatsRow.vue';
import CompactQuickActions from './compact/CompactQuickActions.vue';
import CompactAccounts from './compact/CompactAccounts.vue';
import CompactTopExpenses from './compact/CompactTopExpenses.vue';
import CompactBudget from './compact/CompactBudget.vue';
import CompactTransactions from './compact/CompactTransactions.vue';
import CompactDebts from './compact/CompactDebts.vue';
import CompactSubscriptions from './compact/CompactSubscriptions.vue';
import CompactSettingsLink from './compact/CompactSettingsLink.vue';
import PortfolioInvite from '@/widgets/portfolio-widget/ui/PortfolioInvite.vue';

// Виджет нужен только владельцам криптовалюты — его чанк грузится, когда он показан.
const PortfolioWidget = defineAsyncComponent(
  () => import('@/widgets/portfolio-widget/ui/PortfolioWidget.vue'),
);

const {
  widgetOrder,
  hiddenWidgets,
  quickActionSlots,
  quickActionsLoading,
  visibleAccounts,
  accountsLoading,
  onRefresh,
  scrollContainerRef,
  hasCrypto,
  showPortfolioInvite,
  userId,
  isHidden,
  nav,
  dismissPortfolioInvite,
} = useDashboardContext();

function isVisible(id: WidgetId): boolean {
  return !hiddenWidgets.value.has(id);
}

// slots always contains empty placeholders, so check for actual actions —
// an all-empty compact grid carries no information.
const hasConfiguredQuickActions = computed(() => quickActionSlots.value.some(Boolean));
</script>

<template>
  <PullToRefresh :on-refresh="onRefresh" :container-ref="scrollContainerRef">
    <div
      data-testid="dashboard-compact-layout"
      class="flex flex-col space-y-3 md:max-w-[640px] md:mx-auto"
    >
      <CompactBalanceCard />
      <CompactStatsRow />

      <template v-for="widgetId in widgetOrder" :key="widgetId">
        <CompactQuickActions
          v-if="
            widgetId === 'quick_actions' &&
            isVisible('quick_actions') &&
            (quickActionsLoading || hasConfiguredQuickActions)
          "
        />

        <CompactAccounts
          v-else-if="
            widgetId === 'accounts' &&
            isVisible('accounts') &&
            (accountsLoading || visibleAccounts.length > 0)
          "
        />

        <PortfolioWidget
          v-else-if="widgetId === 'portfolio' && hasCrypto && isVisible('portfolio')"
          data-testid="widget-portfolio"
          :user-id="userId"
          :hidden="isHidden"
          @open="nav.toPortfolio"
        />

        <PortfolioInvite
          v-else-if="widgetId === 'portfolio' && showPortfolioInvite && isVisible('portfolio')"
          data-testid="widget-portfolio-invite"
          @open="nav.toPortfolio"
          @dismiss="dismissPortfolioInvite"
        />

        <CompactTopExpenses v-else-if="widgetId === 'top_expenses' && isVisible('top_expenses')" />

        <CompactBudget v-else-if="widgetId === 'budget' && isVisible('budget')" />

        <CompactTransactions v-else-if="widgetId === 'transactions' && isVisible('transactions')" />

        <CompactDebts v-else-if="widgetId === 'debts' && isVisible('debts')" />

        <CompactSubscriptions
          v-else-if="widgetId === 'subscriptions' && isVisible('subscriptions')"
        />
      </template>

      <CompactSettingsLink />
    </div>
  </PullToRefresh>
</template>
