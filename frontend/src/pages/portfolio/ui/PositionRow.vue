<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { computed } from 'vue';
import { armSharedElement, vSharedElement } from '@/shared/lib/view-transition';
import { CurrencyAmount } from '@/shared/ui/amount';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import ProfitBadge from '@/entities/crypto/ui/ProfitBadge.vue';
import type { PortfolioPosition } from '@/entities/crypto';
import { describePosition } from '../model/positionDisplay';

const props = defineProps<{
  position: PortfolioPosition;
  color: string | null;
}>();

const display = computed(() => describePosition(props.position));
const sharedId = computed(() => `portfolio-${props.position.id}`);
</script>

<template>
  <RouterLink
    :to="{ name: ROUTE_NAMES.PORTFOLIO_CURRENCY, params: { id: position.id } }"
    class="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-light dark:hover:bg-surface-dark"
    :data-testid="`portfolio-row-${position.id}`"
    @click="armSharedElement(sharedId)"
  >
    <CryptoIcon
      v-shared-element="{ id: sharedId, part: 'icon' }"
      :src="position.icon_url"
      :symbol="position.symbol"
      :size="36"
    />

    <div class="flex-1 min-w-0 space-y-0.5">
      <div class="flex items-baseline justify-between gap-3">
        <p class="flex items-center gap-1.5 min-w-0">
          <span
            v-shared-element="{ id: sharedId, part: 'title' }"
            class="font-semibold text-text-primary-light dark:text-text-primary-dark truncate"
          >
            {{ position.symbol }}
          </span>
          <template v-if="display.share">
            <span
              class="size-2 shrink-0 rounded-full"
              :style="{ backgroundColor: color ?? undefined }"
              aria-hidden="true"
            />
            <span class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
              {{ display.share }}
            </span>
          </template>
        </p>
        <p
          v-if="display.value"
          v-shared-element="{ id: sharedId, part: 'amount' }"
          class="shrink-0 font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
        >
          {{ display.value }}
        </p>
        <p
          v-else
          v-shared-element="{ id: sharedId, part: 'amount' }"
          class="shrink-0 text-body-sm text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          Нет курса
        </p>
      </div>

      <div class="flex items-center justify-between gap-3">
        <CurrencyAmount
          :amount="position.quantity"
          :currency="position.code"
          hide-symbol
          class="min-w-0 truncate text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
        />
        <ProfitBadge
          v-if="display.profit"
          :usd="display.profit.usd"
          :percent="display.profit.percent"
          class="shrink-0"
        />
      </div>

      <!-- Подпись стейблкоина стоит здесь, а не на месте плашки: там она съедала количество. -->
      <div
        v-if="display.price || position.is_stablecoin"
        class="flex items-center justify-between gap-3 text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        <span class="truncate">
          {{ display.price }}
          <span
            v-if="display.change24h"
            class="text-text-secondary-light dark:text-text-secondary-dark"
          >
            {{ display.change24h }}
          </span>
        </span>
        <span v-if="position.is_stablecoin" class="shrink-0">Считается долларом</span>
        <span v-else-if="display.averagePrice" class="shrink-0">
          средняя {{ display.averagePrice }}
        </span>
      </div>
    </div>
  </RouterLink>
</template>
