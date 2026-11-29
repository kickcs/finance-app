<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import { DesktopPage, DesktopColumns } from '@/shared/ui/desktop-page';
import { UButton, UCard, UIcon, EmptyState, Skeleton } from '@/shared/ui';
import { usePortfolioPage } from '../model/usePortfolioPage';
import PortfolioSummaryCard from '../ui/PortfolioSummaryCard.vue';
import ClosedPositionRow from '../ui/ClosedPositionRow.vue';
import PortfolioValueChart from '../ui/PortfolioValueChart.vue';
import PositionTableRow from './PositionTableRow.vue';
import { TABLE_GRID } from './tableGrid';

const OpeningPositionSheet = defineAsyncComponent(
  () => import('@/features/add-opening-position/ui/OpeningPositionSheet.vue'),
);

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
  showOpeningPosition,
  sheetRequested,
  openOpeningPosition,
} = usePortfolioPage();
</script>

<template>
  <DesktopPage title="Портфель">
    <template #header-actions>
      <UButton variant="primary" size="sm" data-testid="portfolio-add" @click="openOpeningPosition">
        <UIcon name="add" size="sm" class="mr-1" />
        Начальная позиция
      </UButton>
    </template>

    <DesktopColumns v-if="isLoading">
      <template #main>
        <Skeleton class="h-[320px] w-full rounded-xl" />
      </template>
      <template #aside>
        <Skeleton class="h-[420px] w-full rounded-xl" />
      </template>
    </DesktopColumns>

    <UCard v-else-if="error && !portfolio" class="py-4">
      <EmptyState
        icon="error_outline"
        title="Не удалось загрузить портфель"
        description="Проверьте соединение и попробуйте ещё раз"
        :action="{ label: 'Повторить', onClick: () => refetch() }"
      />
    </UCard>

    <UCard v-else-if="isEmpty" class="py-6" data-testid="portfolio-empty">
      <EmptyState
        icon="pie_chart"
        title="В портфеле пока пусто"
        description="Добавьте криптовалюту, купленную до начала учёта, — начальной позицией"
        :action="{ label: 'Добавить позицию', onClick: openOpeningPosition }"
      />
    </UCard>

    <DesktopColumns v-else-if="portfolio">
      <template #main>
        <section v-if="openPositions.length" class="space-y-3">
          <h2 class="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
            Валюты
          </h2>
          <UCard variant="bordered" padding="none" class="overflow-hidden">
            <div
              :class="[
                TABLE_GRID,
                'border-b border-border-light px-5 py-2.5 text-caption text-text-tertiary-light dark:border-border-dark dark:text-text-tertiary-dark',
              ]"
            >
              <span>Валюта</span>
              <span>Цена · 24 ч</span>
              <span>Количество</span>
              <span class="text-right">Стоимость</span>
              <span class="text-right">Прибыль</span>
            </div>
            <div class="divide-y divide-border-light dark:divide-border-dark">
              <PositionTableRow
                v-for="position in openPositions"
                :key="position.id"
                :position="position"
                :color="colorOf(position)"
              />
            </div>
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

      <template #aside>
        <PortfolioSummaryCard
          :portfolio="portfolio"
          :segments="segments"
          :missing-rate-symbols="missingRateSymbols"
          :rate-time="rateTime"
          :ring-size="220"
        />
      </template>
    </DesktopColumns>

    <OpeningPositionSheet
      v-if="sheetRequested"
      v-model="showOpeningPosition"
      :suggested-currencies="openPositions"
    />
  </DesktopPage>
</template>
