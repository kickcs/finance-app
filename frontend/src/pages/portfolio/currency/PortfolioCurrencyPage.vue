<script lang="ts">
import { defineAsyncComponent } from 'vue';

// Правка операции открывается редко — модалки грузятся по первому тапу.
const EditTransactionModal = defineAsyncComponent(
  () => import('@/features/edit-transaction/ui/EditTransactionModal.vue'),
);
const DeleteTransactionModal = defineAsyncComponent(
  () => import('@/features/edit-transaction/ui/DeleteTransactionModal.vue'),
);
const ConversionSheet = defineAsyncComponent(
  () => import('@/features/add-crypto/ui/ConversionSheet.vue'),
);
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useScrollTop } from '@/shared/lib/hooks/useScrollTop';
import { AppHeader } from '@/widgets/header';
import { goBackOr } from '@/app/router';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { UButton, UCard, UIcon, EmptyState, PullToRefresh, Skeleton } from '@/shared/ui';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { usePortfolioCurrencyPage } from './model/usePortfolioCurrencyPage';
import CurrencySummaryCard from './ui/CurrencySummaryCard.vue';
import PriceRuler from './ui/PriceRuler.vue';
import HoldingsBreakdown from './ui/HoldingsBreakdown.vue';
import CurrencyOperations from './ui/CurrencyOperations.vue';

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

const scrollRef = ref<HTMLElement | null>(null);
const scrollY = useScrollTop(scrollRef);
const isScrolled = computed(() => scrollY.value > 8);

async function handleRefresh() {
  await Promise.all([refetch(), operations.refetch()]);
}
</script>

<template>
  <div
    class="h-full flex flex-col relative bg-background-light dark:bg-background-dark overflow-hidden"
  >
    <AppHeader
      :title="position?.symbol ?? 'Валюта'"
      blur
      class="shrink-0 border-b"
      :class="isScrolled ? 'border-border-light dark:border-border-dark' : 'border-transparent'"
    >
      <template #left>
        <UButton
          variant="ghost"
          size="sm"
          aria-label="Назад"
          @click="goBackOr({ name: ROUTE_NAMES.PORTFOLIO })"
        >
          <UIcon name="arrow_back" size="md" />
        </UButton>
      </template>
    </AppHeader>

    <main
      ref="scrollRef"
      class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain no-scrollbar [-webkit-overflow-scrolling:touch]"
    >
      <PullToRefresh :on-refresh="handleRefresh" :container-ref="scrollRef">
        <div class="px-5 pt-6 pb-[calc(7rem+var(--safe-area-inset-bottom))] space-y-6">
          <template v-if="isLoading">
            <Skeleton class="h-[180px] w-full rounded-xl" />
            <Skeleton class="h-[150px] w-full rounded-xl" />
            <Skeleton v-for="i in 2" :key="i" class="h-[64px] w-full rounded-xl" />
          </template>

          <UCard v-else-if="error && !position" class="py-4">
            <EmptyState
              icon="error_outline"
              title="Не удалось загрузить портфель"
              description="Проверьте соединение и попробуйте ещё раз"
              :action="{ label: 'Повторить', onClick: handleRefresh }"
            />
          </UCard>

          <UCard v-else-if="isNotFound" class="py-4" data-testid="currency-not-found">
            <EmptyState
              icon="search_off"
              title="Валюты нет в портфеле"
              description="Возможно, её операции удалены"
              :action="{
                label: 'К портфелю',
                onClick: () => goBackOr({ name: ROUTE_NAMES.PORTFOLIO }),
              }"
            />
          </UCard>

          <template v-else-if="position && display">
            <CurrencySummaryCard :position="position" :display="display" :is-open="isOpen" />
            <UButton
              v-if="canExchange"
              variant="secondary"
              class="w-full"
              data-testid="currency-exchange"
              @click="exchange.open"
            >
              <UIcon name="currency_exchange" size="sm" class="mr-1.5" />
              Обменять {{ position.symbol }}
            </UButton>
            <PriceRuler
              v-if="ruler"
              :ruler="ruler"
              :change24h="display.change24h"
              :rate-time="rateTime"
            />
            <HoldingsBreakdown
              v-if="isOpen && holdings.length"
              :holdings="holdings"
              :currency="position.code"
              :color="color"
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
        </div>
      </PullToRefresh>
    </main>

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
  </div>
</template>
