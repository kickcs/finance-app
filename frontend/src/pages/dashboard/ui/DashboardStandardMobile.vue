<script setup lang="ts">
import { PullToRefresh } from '@/shared/ui';
import type { WidgetId } from '@/shared/api/database.types';
import { PushNotificationBanner } from '@/widgets/push-notification-banner';
import { cn } from '@/shared/lib/utils';
import HomeBalance from './home/HomeBalance.vue';
import HomeQuickActions from './home/HomeQuickActions.vue';
import HomeDebtRings from './home/HomeDebtRings.vue';
import HomeSpending from './home/HomeSpending.vue';
import './home/homeEntrance.css';
import { useDashboardContext } from '../model/dashboardContext';
import { useFirstHomeEntrance } from '../model/useFirstHomeEntrance';

const { recentTransactions, hiddenWidgets, scrollContainerRef, onRefresh } = useDashboardContext();

const entrance = useFirstHomeEntrance();

// Порядок на телефоне фиксированный: баланс со счетами, быстрые траты, долги, операции.
const shows = (id: WidgetId) => !hiddenWidgets.value.has(id);
</script>

<template>
  <PullToRefresh :on-refresh="onRefresh" :container-ref="scrollContainerRef">
    <!-- Секции с пустым содержимым (v-if внутри) скрыты через empty:hidden вместе с отступом.
         Отступы подобраны по видимым краям: у колец и строки «Потрачено» свой воздух в строках. -->
    <div data-testid="dashboard-mobile-layout" class="flex flex-col pt-5">
      <section>
        <HomeBalance :show-accounts="shows('accounts')" :entrance="entrance" />
      </section>

      <section :class="cn('mt-6 empty:hidden', entrance && 'home-entrance-rest')">
        <PushNotificationBanner :transaction-count="recentTransactions.length" />
      </section>

      <section
        v-if="shows('quick_actions')"
        data-testid="widget-quick-actions"
        :class="cn('mt-10 empty:hidden', entrance && 'home-entrance-rest')"
      >
        <HomeQuickActions />
      </section>

      <section
        v-if="shows('debts')"
        data-testid="widget-debts"
        :class="cn('mt-10 empty:hidden', entrance && 'home-entrance-rest')"
      >
        <HomeDebtRings :entrance="entrance" />
      </section>

      <section
        v-if="shows('transactions')"
        data-testid="widget-activity"
        :class="cn('mt-6', entrance && 'home-entrance-rest')"
      >
        <HomeSpending />
      </section>
    </div>
  </PullToRefresh>
</template>
