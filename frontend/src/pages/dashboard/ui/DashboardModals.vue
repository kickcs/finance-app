<script lang="ts">
import { defineAsyncComponent } from 'vue';

// Модалки не нужны первому кадру Главной, а тянут календарь, выбор категорий и
// шторки — грузим их чанки при первом открытии
const InstallPwaModal = defineAsyncComponent(
  () => import('@/features/install-pwa/ui/InstallPwaModal.vue'),
);
const QuickActionModal = defineAsyncComponent(
  () => import('@/features/configure-quick-action/ui/QuickActionModal.vue'),
);
const FinancialPeriodModal = defineAsyncComponent(
  () => import('@/features/configure-financial-period/ui/FinancialPeriodModal.vue'),
);
const SetBudgetSheet = defineAsyncComponent(
  () => import('@/features/set-budget/ui/SetBudgetSheet.vue'),
);
</script>

<script setup lang="ts">
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import type { BudgetCurrentResponse } from '@/entities/budget';
import type { QuickAction, QuickActionPayload } from '@/features/configure-quick-action';
import { reactive, watchEffect } from 'vue';

/**
 * Четыре модалки Главной, общие для мобильной и десктопной страниц:
 * PWA-инсталляция, быстрое действие, финансовый период, бюджет. Всё, чего нет
 * в DashboardContext, приходит пропами.
 */
const props = defineProps<{
  showInstallModal: boolean;
  showQuickActionModal: boolean;
  showFinancialPeriodModal: boolean;
  showBudgetSheet: boolean;
  accounts: AccountWithBalances[];
  expenseCategories: Category[];
  editingAction: QuickAction | null;
  budget: BudgetCurrentResponse | null;
  isBudgetOverride: boolean;
  budgetSaving: boolean;
}>();
const emit = defineEmits<{
  'update:showInstallModal': [value: boolean];
  'update:showQuickActionModal': [value: boolean];
  'update:showFinancialPeriodModal': [value: boolean];
  'update:showBudgetSheet': [value: boolean];
  'quick-action-save': [action: QuickActionPayload];
  'quick-action-delete': [];
  'budget-save': [amount: number];
  'budget-reset': [];
}>();
// Однажды открытая модалка остаётся смонтированной: иначе v-if срезал бы
// анимацию закрытия
const opened = reactive({ install: false, quickAction: false, period: false, budget: false });
watchEffect(() => {
  if (props.showInstallModal) opened.install = true;
  if (props.showQuickActionModal) opened.quickAction = true;
  if (props.showFinancialPeriodModal) opened.period = true;
  if (props.showBudgetSheet) opened.budget = true;
});
</script>

<template>
  <InstallPwaModal
    v-if="opened.install"
    :model-value="showInstallModal"
    @update:model-value="emit('update:showInstallModal', $event)"
  />

  <QuickActionModal
    v-if="opened.quickAction"
    :model-value="showQuickActionModal"
    :accounts="accounts"
    :expense-categories="expenseCategories"
    :edit-action="editingAction"
    @update:model-value="emit('update:showQuickActionModal', $event)"
    @save="emit('quick-action-save', $event)"
    @delete="emit('quick-action-delete')"
  />

  <FinancialPeriodModal
    v-if="opened.period"
    :model-value="showFinancialPeriodModal"
    @update:model-value="emit('update:showFinancialPeriodModal', $event)"
  />

  <SetBudgetSheet
    v-if="opened.budget"
    :model-value="showBudgetSheet"
    :current-amount="budget?.budget?.amount"
    :is-override="isBudgetOverride"
    :is-saving="budgetSaving"
    @update:model-value="emit('update:showBudgetSheet', $event)"
    @save="emit('budget-save', $event)"
    @reset="emit('budget-reset')"
  />
</template>
