<script setup lang="ts">
import { computed, ref } from 'vue';
import { UBadge } from '@/shared/ui/badge';
import { UCard } from '@/shared/ui/card';
import { UIcon } from '@/shared/ui/icon';
import { formatShare } from '@/shared/lib/format/currency';
import {
  formatProfitPercent,
  formatUsd,
  profitTone,
  type CryptoPortfolio,
} from '@/entities/crypto';
import DonutChart from '@/widgets/analytics/donut-chart/ui/DonutChart.vue';
import type { DonutSegment } from '@/widgets/analytics/donut-chart';
import { fitAmount } from '../model/fitAmount';

const props = withDefaults(
  defineProps<{
    portfolio: CryptoPortfolio;
    segments: DonutSegment[];
    missingRateSymbols: string[];
    rateTime: string | null;
    /** Диаметр кольца: на десктопе колонка шире. */
    ringSize?: number;
  }>(),
  { ringSize: 184 },
);

// Без cn(): tailwind-merge считает размеры вроде `text-h3` цветом и выкинул бы один из классов.
const TONE_TEXT = {
  profit: 'text-success',
  loss: 'text-danger',
  flat: 'text-text-primary-light dark:text-text-primary-dark',
} as const;
const TONE_BADGE = { profit: 'success', loss: 'danger', flat: 'neutral' } as const;

// Тап по сегменту показывает в центре валюту, повторный — снова итог.
const selectedId = ref<string | null>(null);
function toggleSegment(segment: DonutSegment) {
  selectedId.value = selectedId.value === segment.id ? null : segment.id;
}

/** Сколько символов суммы помещается в дырку кольца: она растёт вместе с диаметром. */
const centerChars = computed(() => (props.ringSize >= 200 ? 14 : 11));

const mainTotal = computed(() => {
  const { total_value, currency, total_usd_value } = props.portfolio;
  if (total_value === null || currency === 'USD') return fitAmount(total_usd_value, 'USD', 11);
  return fitAmount(total_value, currency, centerChars.value);
});

// Под итогом в основной валюте — тот же итог в USD; если основная и есть USD, повтор не нужен.
const usdTotal = computed(() => {
  const { total_value, currency, total_usd_value } = props.portfolio;
  if (total_value === null || currency === 'USD') return null;
  return fitAmount(total_usd_value, 'USD', 11);
});

const unrealizedTone = computed(() => profitTone(props.portfolio.unrealized_usd_profit));
const realizedTone = computed(() => profitTone(props.portfolio.realized_usd_profit));
</script>

<template>
  <UCard variant="bordered" class="p-5" data-testid="portfolio-summary">
    <div class="flex justify-center" data-testid="portfolio-ring">
      <DonutChart
        :segments="segments"
        :total="portfolio.total_usd_value"
        currency="USD"
        :size="ringSize"
        :selected-id="selectedId"
        @segment-click="toggleSegment"
      >
        <template #center="{ segment }">
          <div class="flex flex-col items-center max-w-full" data-testid="portfolio-ring-center">
            <template v-if="segment">
              <span class="text-caption-sm font-semibold" :style="{ color: segment.color }">
                {{ segment.label }}
              </span>
              <span
                class="text-body font-bold tabular-nums truncate max-w-full text-text-primary-light dark:text-text-primary-dark"
              >
                {{ fitAmount(segment.value, 'USD', centerChars) }}
              </span>
              <span class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
                {{ formatShare(segment.percent) }}
              </span>
            </template>
            <template v-else>
              <span class="text-caption-sm text-text-tertiary-light dark:text-text-tertiary-dark">
                Итого
              </span>
              <span
                class="font-bold tabular-nums truncate max-w-full text-text-primary-light dark:text-text-primary-dark"
                :class="ringSize >= 200 ? 'text-body-lg' : 'text-body'"
              >
                {{ mainTotal }}
              </span>
              <span
                v-if="usdTotal"
                class="text-caption tabular-nums truncate max-w-full text-text-secondary-light dark:text-text-secondary-dark"
              >
                {{ usdTotal }}
              </span>
            </template>
          </div>
        </template>
      </DonutChart>
    </div>

    <div
      class="mt-5 pt-4 space-y-3 border-t border-border-light dark:border-border-dark"
      data-testid="portfolio-profit"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-body-sm font-medium text-text-primary-light dark:text-text-primary-dark">
            Нереализованная прибыль
          </p>
          <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
            без стейблкоинов
          </p>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <span class="text-h3 font-bold tabular-nums" :class="TONE_TEXT[unrealizedTone]">
            {{ formatUsd(portfolio.unrealized_usd_profit, { sign: true }) }}
          </span>
          <UBadge
            v-if="portfolio.unrealized_profit_percent !== null"
            :variant="TONE_BADGE[unrealizedTone]"
            size="xs"
            class="tabular-nums"
          >
            {{ formatProfitPercent(portfolio.unrealized_profit_percent) }}
          </UBadge>
        </div>
      </div>

      <div
        v-if="portfolio.realized_usd_profit !== 0"
        class="flex items-center justify-between gap-3"
      >
        <span class="text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
          Реализованная прибыль
        </span>
        <span class="text-body-sm font-semibold tabular-nums" :class="TONE_TEXT[realizedTone]">
          {{ formatUsd(portfolio.realized_usd_profit, { sign: true }) }}
        </span>
      </div>
    </div>

    <div
      v-if="portfolio.is_incomplete || rateTime"
      class="mt-4 space-y-1"
      data-testid="portfolio-rate-note"
    >
      <p v-if="portfolio.is_incomplete" class="flex items-start gap-1.5 text-caption text-warning">
        <UIcon name="warning" size="xs" class="mt-0.5 shrink-0" />
        <span>
          Итог неполный: нет курса
          {{ missingRateSymbols.length ? missingRateSymbols.join(', ') : 'части валют' }}
        </span>
      </p>
      <p v-if="rateTime" class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
        По курсу на {{ rateTime }}
      </p>
    </div>
  </UCard>
</template>
