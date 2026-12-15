<script lang="ts">
import { defineAsyncComponent } from 'vue';

// Лоадеры создаём в module scope, чтобы они не захватывали setup компонента.
const EditTransactionModal = defineAsyncComponent(
  () => import('@/features/edit-transaction/ui/EditTransactionModal.vue'),
);
const ConversionSheet = defineAsyncComponent(
  () => import('@/features/add-crypto/ui/ConversionSheet.vue'),
);
const DeleteTransactionModal = defineAsyncComponent(
  () => import('@/features/edit-transaction/ui/DeleteTransactionModal.vue'),
);
</script>

<script setup lang="ts">
import { DesktopPage, DesktopColumns } from '@/shared/ui/desktop-page';
import { UButton, UCard, UIcon, EmptyState, Skeleton } from '@/shared/ui';
import { goBackOr } from '@/app/router';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { usePortfolioCurrencyPage } from '../model/usePortfolioCurrencyPage';
import CurrencySummaryCard from '../ui/CurrencySummaryCard.vue';
import PriceRuler from '../ui/PriceRuler.vue';
import HoldingsBreakdown from '../ui/HoldingsBreakdown.vue';
import CurrencyOperations from '../ui/CurrencyOperations.vue';

const {
  position,
  isOpen,
  isLoading,
  isNotFound,
  error,
  refetch,
  color,
  display,
  ruler,
  holdings,
  rateTime,
  operations,
  operationGroups,
  editFlow,
  accounts,
  accountName,
  canExchange,
  exchange,
} = usePortfolioCurrencyPage();
const { currency } = useUserCurrency();
const {
  selectedTransaction,
  showEditModal,
  showDeleteModal,
  isUpdating,
  isDeleting,
  editError,
  handleTransactionClick,
  saveTransaction,
  handleDeleteClick,
  handleDeleteTransaction,
  closeEditModal,
} = editFlow;

const toPortfolio = () => goBackOr({ name: ROUTE_NAMES.PORTFOLIO });
</script>

<template>
  <DesktopPage :title="position ? `${position.symbol} · ${position.name}` : 'Валюта'">
    <template #header-actions>
      <UButton variant="ghost" size="sm" @click="toPortfolio">
        <UIcon name="arrow_back" size="sm" class="mr-1" />
        Портфель
      </UButton>
      <UButton
        v-if="canExchange && position"
        variant="secondary"
        size="sm"
        data-testid="currency-exchange"
        @click="exchange.open"
      >
        <UIcon name="currency_exchange" size="sm" class="mr-1" />
        Обменять {{ position.symbol }}
      </UButton>
    </template>

    <DesktopColumns v-if="isLoading">
      <template #main>
        <Skeleton class="h-[160px] w-full rounded-xl" />
        <Skeleton class="h-[320px] w-full rounded-xl" />
      </template>
      <template #aside>
        <Skeleton class="h-[260px] w-full rounded-xl" />
      </template>
    </DesktopColumns>

    <UCard v-else-if="error && !position" class="py-4">
      <EmptyState
        icon="error_outline"
        title="Не удалось загрузить портфель"
        description="Проверьте соединение и попробуйте ещё раз"
        :action="{ label: 'Повторить', onClick: () => refetch() }"
      />
    </UCard>

    <UCard v-else-if="isNotFound" class="py-6" data-testid="currency-not-found">
      <EmptyState
        icon="search_off"
        title="Валюты нет в портфеле"
        description="Возможно, её операции удалены"
        :action="{ label: 'К портфелю', onClick: toPortfolio }"
      />
    </UCard>

    <DesktopColumns v-else-if="position && display">
      <template #main>
        <PriceRuler
          v-if="ruler"
          :ruler="ruler"
          :change24h="display.change24h"
          :rate-time="rateTime"
        />
        <CurrencyOperations
          :groups="operationGroups"
          :loading="operations.isLoading.value"
          :has-next-page="operations.hasNextPage.value"
          :is-fetching-next-page="operations.isFetchingNextPage.value"
          :account-name="accountName"
          @load-more="operations.fetchNextPage()"
          @transaction-click="handleTransactionClick"
        />
      </template>

      <template #aside>
        <CurrencySummaryCard :position="position" :display="display" :is-open="isOpen" />
        <HoldingsBreakdown
          v-if="isOpen && holdings.length"
          :holdings="holdings"
          :currency="position.code"
          :color="color"
        />
      </template>
    </DesktopColumns>

    <EditTransactionModal
      v-if="selectedTransaction"
      v-model="showEditModal"
      :transaction="selectedTransaction"
      :accounts="accounts"
      :currency="currency"
      :is-updating="isUpdating"
      :error="editError"
      :on-save="saveTransaction"
      @saved="closeEditModal"
      @cancel="closeEditModal"
      @delete="handleDeleteClick"
    />
    <DeleteTransactionModal
      v-if="selectedTransaction"
      v-model="showDeleteModal"
      :transaction="selectedTransaction"
      :accounts="accounts"
      :currency="currency"
      :is-deleting="isDeleting"
      @confirm="handleDeleteTransaction"
    />
    <ConversionSheet
      v-if="exchange.requested.value && position"
      v-model="exchange.show.value"
      :initial-gave="position.code"
    />
  </DesktopPage>
</template>
