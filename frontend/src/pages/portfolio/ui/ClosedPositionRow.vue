<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import ProfitBadge from '@/entities/crypto/ui/ProfitBadge.vue';
import type { PortfolioPosition } from '@/entities/crypto';

defineProps<{ position: PortfolioPosition }>();
</script>

<template>
  <RouterLink
    :to="{ name: ROUTE_NAMES.PORTFOLIO_CURRENCY, params: { id: position.id } }"
    class="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-light dark:hover:bg-surface-dark"
    :data-testid="`portfolio-closed-${position.id}`"
  >
    <CryptoIcon :src="position.icon_url" :symbol="position.symbol" :size="28" class="opacity-60" />
    <p class="flex flex-1 min-w-0 items-baseline gap-1.5 text-body-sm">
      <span class="font-medium text-text-secondary-light dark:text-text-secondary-dark">
        {{ position.symbol }}
      </span>
      <span class="truncate text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ position.name }}
      </span>
    </p>
    <ProfitBadge
      v-if="position.realized_usd_profit !== null"
      :usd="position.realized_usd_profit"
      class="shrink-0"
    />
  </RouterLink>
</template>
