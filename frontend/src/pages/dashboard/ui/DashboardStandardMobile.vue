<script setup lang="ts">
import { PullToRefresh } from '@/shared/ui';
import type { WidgetId } from '@/shared/api/database.types';
import { PushNotificationBanner } from '@/widgets/push-notification-banner';
import { cn } from '@/shared/lib/utils';
import HomeBalance from './home/HomeBalance.vue';
import HomeQuickActions from './home/HomeQuickActions.vue';
import HomeDebtRings from './home/HomeDebtRings.vue';
import HomeSpending from './home/HomeSpending.vue';
import { useDashboardContext } from '../model/dashboardContext';
import { useStaggerAnimation } from '../model/useStaggerAnimation';

const { recentTransactions, hiddenWidgets, scrollContainerRef, onRefresh } = useDashboardContext();

const { staggerClass } = useStaggerAnimation();

// Порядок на телефоне фиксированный: баланс со счетами, быстрые траты, долги, операции.
const shows = (id: WidgetId) => !hiddenWidgets.value.has(id);
</script>

<template>
  <PullToRefresh :on-refresh="onRefresh" :container-ref="scrollContainerRef">
    <!-- Секции с пустым содержимым (v-if внутри) скрыты через empty:hidden вместе с отступом. -->
    <div data-testid="dashboard-mobile-layout" class="flex flex-col pt-4">
      <section :class="staggerClass('delay-75')">
        <HomeBalance :show-accounts="shows('accounts')" />
      </section>

      <section class="mt-6 empty:hidden">
        <PushNotificationBanner :transaction-count="recentTransactions.length" />
      </section>

      <section
        v-if="shows('quick_actions')"
        data-testid="widget-quick-actions"
        :class="cn('mt-8 empty:hidden', staggerClass('delay-150'))"
      >
        <HomeQuickActions />
      </section>

      <section
        v-if="shows('debts')"
        data-testid="widget-debts"
        :class="cn('mt-10 empty:hidden', staggerClass('delay-150'))"
      >
        <HomeDebtRings />
      </section>

      <section
        v-if="shows('transactions')"
        data-testid="widget-activity"
        :class="cn('mt-10', staggerClass('delay-300'))"
      >
        <HomeSpending />
      </section>
    </div>
  </PullToRefresh>
</template>
