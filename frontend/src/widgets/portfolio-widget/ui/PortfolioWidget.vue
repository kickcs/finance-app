<script setup lang="ts">
import { computed } from 'vue';
import { IconBadge } from '@/shared/ui/icon-badge';
import { UIcon } from '@/shared/ui/icon';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { formatMasked, formatShare } from '@/shared/lib/format/currency';
import {
  assignSegmentColors,
  isOpenPosition,
  useCryptoPortfolio,
  type PortfolioPosition,
} from '@/entities/crypto';
import ProfitBadge from '@/entities/crypto/ui/ProfitBadge.vue';

const props = defineProps<{
  userId: string | null;
  hidden: boolean;
}>();

defineEmits<{ open: [] }>();

const LEGEND_LIMIT = 3;

const { portfolio, isLoading } = useCryptoPortfolio(() => props.userId);

const open = computed(() => portfolio.value?.positions.filter(isOpenPosition) ?? []);
// Цвета те же, что у кольца на странице «Портфель»: раздаются по тому же списку валют.
const colors = computed(() => assignSegmentColors(open.value.map((p) => p.id)));
const shared = computed(() => open.value.filter((p) => (p.share ?? 0) > 0));
const legend = computed(() => shared.value.slice(0, LEGEND_LIMIT));
const restCount = computed(() => shared.value.length - legend.value.length);

const colorOf = (p: PortfolioPosition) => colors.value.get(p.id);
const showProfit = computed(
  () => !props.hidden && !!portfolio.value && portfolio.value.unrealized_usd_profit !== 0,
);
</script>

<template>
  <button
    type="button"
    data-testid="portfolio-widget"
    class="block w-full space-y-3 rounded-2xl border border-border-light bg-card-light p-4 text-left transition-colors hover:bg-surface-light/60 dark:border-border-dark dark:bg-card-dark dark:hover:bg-surface-dark/60"
    @click="$emit('open')"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <IconBadge
          icon="candlestick_chart"
          size="sm"
          bg-class="bg-surface-light dark:bg-surface-dark"
          icon-class="text-text-secondary-light dark:text-text-secondary-dark"
        />
        <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
          Портфель
        </span>
      </div>
      <UIcon
        name="chevron_right"
        size="sm"
        class="text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </div>

    <div v-if="isLoading" class="space-y-3" aria-hidden="true">
      <Skeleton class="h-6 w-32 rounded" />
      <Skeleton class="h-2 w-full rounded-full" />
    </div>

    <template v-else-if="portfolio">
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span
          class="text-xl font-bold tabular-nums text-text-primary-light dark:text-text-primary-dark"
        >
          {{ formatMasked(portfolio.total_usd_value, 'USD', hidden) }}
        </span>
        <ProfitBadge
          v-if="showProfit"
          :usd="portfolio.unrealized_usd_profit"
          :percent="portfolio.unrealized_profit_percent"
        />
      </div>

      <template v-if="shared.length">
        <div
          class="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-light dark:bg-surface-dark"
          aria-hidden="true"
        >
          <span
            v-for="p in shared"
            :key="p.id"
            class="h-full first:rounded-l-full last:rounded-r-full"
            :style="{ width: `${(p.share ?? 0) * 100}%`, backgroundColor: colorOf(p) }"
          />
        </div>
        <ul
          class="flex flex-wrap gap-x-3 gap-y-1 text-caption text-text-secondary-light dark:text-text-secondary-dark"
        >
          <li v-for="p in legend" :key="p.id" class="flex items-center gap-1.5">
            <span
              class="size-2 rounded-full"
              :style="{ backgroundColor: colorOf(p) }"
              aria-hidden="true"
            />
            <span class="font-medium">{{ p.symbol }}</span>
            <span class="tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark">
              {{ formatShare((p.share ?? 0) * 100) }}
            </span>
          </li>
          <li v-if="restCount > 0" class="text-text-tertiary-light dark:text-text-tertiary-dark">
            ещё {{ restCount }}
          </li>
        </ul>
      </template>
    </template>

    <p v-else class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
      Не удалось загрузить — откройте портфель
    </p>
  </button>
</template>
