<script lang="ts">
import { defineAsyncComponent } from 'vue';

// Форма нужна редко — её чанк грузится при первом открытии.
const AddCryptoSheet = defineAsyncComponent(
  () => import('@/features/add-crypto/ui/AddCryptoSheet.vue'),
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
import { usePortfolioPage } from './model/usePortfolioPage';
import PortfolioSummaryCard from './ui/PortfolioSummaryCard.vue';
import PositionRow from './ui/PositionRow.vue';
import ClosedPositionRow from './ui/ClosedPositionRow.vue';
import PortfolioValueChart from './ui/PortfolioValueChart.vue';
import PortfolioEmptyState from './ui/PortfolioEmptyState.vue';

const {
  portfolio,
  isLoading,
  error,
  refetch,
  openPositions,
  closedPositions,
  segments,
  colorOf,
  missingRateSymbols,
  rateTime,
  isEmpty,
  historyPoints,
  showValueChart,
  showAddCrypto,
  sheetRequested,
  addCryptoRequest,
  openAddCrypto,
  exchange,
} = usePortfolioPage();

const scrollRef = ref<HTMLElement | null>(null);
const scrollY = useScrollTop(scrollRef);
const isScrolled = computed(() => scrollY.value > 8);

async function handleRefresh() {
  await refetch();
}
</script>

<template>
  <div
    class="h-full flex flex-col relative bg-background-light dark:bg-background-dark overflow-hidden"
  >
    <AppHeader
      title="Портфель"
      blur
      class="shrink-0 border-b"
      :class="isScrolled ? 'border-border-light dark:border-border-dark' : 'border-transparent'"
    >
      <template #left>
        <UButton
          variant="ghost"
          size="sm"
          aria-label="Назад"
          @click="goBackOr({ name: ROUTE_NAMES.DASHBOARD })"
        >
          <UIcon name="arrow_back" size="md" />
        </UButton>
      </template>
      <template #actions>
        <UButton
          v-if="openPositions.length"
          variant="ghost"
          icon-only
          aria-label="Обменять криптовалюту"
          data-testid="portfolio-exchange"
          @click="exchange.open"
        >
          <UIcon name="currency_exchange" size="md" />
        </UButton>
        <UButton
          variant="ghost"
          icon-only
          aria-label="Добавить криптовалюту"
          data-testid="portfolio-add"
          @click="openAddCrypto()"
        >
          <UIcon name="add" size="md" />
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
            <Skeleton class="h-[340px] w-full rounded-xl" />
            <Skeleton v-for="i in 3" :key="i" class="h-[76px] w-full rounded-xl" />
          </template>

          <UCard v-else-if="error && !portfolio" class="py-4">
            <EmptyState
              icon="error_outline"
              title="Не удалось загрузить портфель"
              description="Проверьте соединение и попробуйте ещё раз"
              :action="{ label: 'Повторить', onClick: handleRefresh }"
            />
          </UCard>

          <PortfolioEmptyState
            v-else-if="isEmpty"
            @place="openAddCrypto({ place: $event })"
            @existing-account="openAddCrypto({ existingAccount: true })"
          />

          <template v-else-if="portfolio">
            <PortfolioSummaryCard
              :portfolio="portfolio"
              :segments="segments"
              :missing-rate-symbols="missingRateSymbols"
              :rate-time="rateTime"
            />

            <section v-if="openPositions.length" class="space-y-3">
              <h2
                class="text-base font-semibold text-text-primary-light dark:text-text-primary-dark"
              >
                Валюты
              </h2>
              <UCard
                variant="bordered"
                padding="none"
                class="divide-y divide-border-light dark:divide-border-dark overflow-hidden"
              >
                <PositionRow
                  v-for="position in openPositions"
                  :key="position.id"
                  :position="position"
                  :color="colorOf(position)"
                />
              </UCard>
            </section>

            <PortfolioValueChart v-if="showValueChart" :points="historyPoints" />

            <section v-if="closedPositions.length" class="space-y-3">
              <h2
                class="text-body-sm font-semibold text-text-secondary-light dark:text-text-secondary-dark"
              >
                Продано полностью
              </h2>
              <UCard
                variant="bordered"
                padding="none"
                class="divide-y divide-border-light dark:divide-border-dark overflow-hidden"
              >
                <ClosedPositionRow
                  v-for="position in closedPositions"
                  :key="position.id"
                  :position="position"
                />
              </UCard>
            </section>
          </template>
        </div>
      </PullToRefresh>
    </main>

    <AddCryptoSheet
      v-if="sheetRequested"
      v-model="showAddCrypto"
      :place="addCryptoRequest.place"
      :existing-account="addCryptoRequest.existingAccount"
      :suggested-currencies="openPositions"
    />
    <ConversionSheet v-if="exchange.requested.value" v-model="exchange.show.value" />
  </div>
</template>
