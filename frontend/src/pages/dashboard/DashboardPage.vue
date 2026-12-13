<script setup lang="ts">
import { ref, watch } from 'vue';
import { PageContainer } from '@/shared/ui';
import { InstallPwaBanner } from '@/features/install-pwa';

import { useDashboardPage } from './model/useDashboardPage';

import DashboardMobileHeader from './ui/DashboardMobileHeader.vue';
import DashboardStandardMobile from './ui/DashboardStandardMobile.vue';
import DashboardModals from './ui/DashboardModals.vue';

const {
  greeting,
  userName,
  isHidden,
  showInstallModal,
  showBudgetSheet,
  isBudgetOverride,
  showFinancialPeriodModal,
  showSettingsDot,
  isScrolledPastBalance,
  setScrollContainer,
  handleSettingsClick,
  handleBudgetSave,
  handleBudgetReset,
  toggleHidden,
  quickActions,
  data,
  nav,
} = useDashboardPage({ settingsHint: false });

const { totalBalance, currency, accounts, expenseCategories, budgetQuery } = data;
const { budget, isSaving: budgetSaving } = budgetQuery;
const { showQuickActionModal, editingAction, handleSave, handleDelete } = quickActions;

// Скролл-контейнер приходит из PageContainer — десктопная страница берёт его
// из DesktopPage тем же приёмом.
const pageContainerRef = ref<InstanceType<typeof PageContainer>>();
watch(
  () => pageContainerRef.value?.scrollRef,
  (el) => setScrollContainer(el),
  { immediate: true },
);
</script>

<template>
  <PageContainer ref="pageContainerRef" class="min-w-0 relative">
    <template #header>
      <DashboardMobileHeader
        :user-name="userName"
        :greeting="greeting"
        :total-balance="totalBalance"
        :currency="currency"
        :is-hidden="isHidden"
        :is-scrolled-past-balance="isScrolledPastBalance"
        :show-settings-dot="showSettingsDot"
        @profile-click="nav.toProfile"
        @settings-click="handleSettingsClick"
        @balance-click="nav.toAccounts"
        @toggle-hidden="toggleHidden"
      />
    </template>

    <main data-testid="dashboard-main" class="relative z-10 pt-3 pb-28">
      <!-- Скрытый баннер оставляет только комментарий v-if — пустая обёртка не даёт отступа. -->
      <div class="mb-1 empty:hidden">
        <InstallPwaBanner @install="showInstallModal = true" />
      </div>

      <DashboardStandardMobile />
    </main>

    <DashboardModals
      v-model:show-install-modal="showInstallModal"
      v-model:show-quick-action-modal="showQuickActionModal"
      v-model:show-financial-period-modal="showFinancialPeriodModal"
      v-model:show-budget-sheet="showBudgetSheet"
      :accounts="accounts"
      :expense-categories="expenseCategories"
      :editing-action="editingAction"
      :budget="budget"
      :is-budget-override="isBudgetOverride"
      :budget-saving="budgetSaving"
      @quick-action-save="handleSave"
      @quick-action-delete="handleDelete"
      @budget-save="handleBudgetSave"
      @budget-reset="handleBudgetReset"
    />
  </PageContainer>
</template>
