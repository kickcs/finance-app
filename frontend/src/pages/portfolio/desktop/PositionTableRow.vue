<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { computed } from 'vue';
import { UBadge } from '@/shared/ui/badge';
import { CurrencyAmount } from '@/shared/ui/amount';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import ProfitBadge from '@/entities/crypto/ui/ProfitBadge.vue';
import type { PortfolioPosition } from '@/entities/crypto';
import { describePosition } from '../model/positionDisplay';
import { TABLE_GRID } from './tableGrid';

const props = defineProps<{
  position: PortfolioPosition;
  color: string | null;
}>();

const display = computed(() => describePosition(props.position));
</script>

<template>
  <RouterLink
    :to="{ name: ROUTE_NAMES.PORTFOLIO_CURRENCY, params: { id: position.id } }"
    :class="[
      TABLE_GRID,
      'items-center px-5 py-3 transition-colors hover:bg-surface-light dark:hover:bg-surface-dark',
    ]"
    :data-testid="`portfolio-row-${position.id}`"
  >
    <div class="flex min-w-0 items-center gap-3">
      <CryptoIcon :src="position.icon_url" :symbol="position.symbol" :size="32" />
      <div class="min-w-0">
        <p class="flex items-center gap-1.5">
          <span class="font-semibold text-text-primary-light dark:text-text-primary-dark">
            {{ position.symbol }}
          </span>
          <span
            v-if="display.share"
            class="size-2 shrink-0 rounded-full"
            :style="{ backgroundColor: color ?? undefined }"
            aria-hidden="true"
          />
        </p>
        <p class="truncate text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
          {{ position.name }}
        </p>
      </div>
    </div>

    <div class="min-w-0 text-body-sm tabular-nums">
      <template v-if="display.price">
        <p class="text-text-primary-light dark:text-text-primary-dark">{{ display.price }}</p>
        <p
          v-if="display.change24h"
          class="text-caption text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ display.change24h }}
        </p>
      </template>
      <p v-else class="text-text-tertiary-light dark:text-text-tertiary-dark">Нет курса</p>
    </div>

    <CurrencyAmount
      :amount="position.quantity"
      :currency="position.code"
      hide-symbol
      class="min-w-0 truncate text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
    />

    <div class="min-w-0 text-right tabular-nums">
      <template v-if="display.value">
        <p class="font-semibold text-text-primary-light dark:text-text-primary-dark">
          {{ display.value }}
        </p>
        <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
          {{ display.share }}
        </p>
      </template>
      <p v-else class="text-body-sm text-text-tertiary-light dark:text-text-tertiary-dark">—</p>
    </div>

    <div class="flex min-w-0 flex-col items-end gap-0.5">
      <ProfitBadge
        v-if="display.profit"
        :usd="display.profit.usd"
        :percent="display.profit.percent"
      />
      <UBadge v-else-if="position.is_stablecoin" variant="neutral" size="xs">
        Считается долларом
      </UBadge>
      <span
        v-if="display.averagePrice"
        class="text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        средняя {{ display.averagePrice }}
      </span>
    </div>
  </RouterLink>
</template>
