<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { UCard } from '@/shared/ui/card';
import { CurrencyAmount } from '@/shared/ui/amount';
import { formatShare } from '@/shared/lib/format/currency';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { armSharedElement, vSharedElement } from '@/shared/lib/view-transition';
import { formatUsd } from '@/entities/crypto';
import type { Holding } from '../model/holdings';

defineProps<{
  holdings: Holding[];
  currency: string;
  color: string | null;
}>();
</script>

<template>
  <section class="space-y-3" data-testid="holdings">
    <h2 class="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
      Где хранится
    </h2>
    <UCard
      variant="bordered"
      padding="none"
      class="divide-y divide-border-light dark:divide-border-dark overflow-hidden"
    >
      <RouterLink
        v-for="holding in holdings"
        :key="holding.accountId"
        :to="{ name: ROUTE_NAMES.ACCOUNT_DETAIL, params: { id: holding.accountId } }"
        class="block px-4 py-3 transition-colors hover:bg-surface-light dark:hover:bg-surface-dark"
        data-testid="holding-row"
        @click="armSharedElement(`account-${holding.accountId}`)"
      >
        <div class="flex items-baseline justify-between gap-3">
          <p
            v-shared-element="{ id: `account-${holding.accountId}`, part: 'title' }"
            class="min-w-0 truncate font-medium text-text-primary-light dark:text-text-primary-dark"
          >
            {{ holding.accountName }}
          </p>
          <p
            class="shrink-0 text-body-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
          >
            {{ formatShare(holding.share * 100) }}
          </p>
        </div>
        <div class="mt-0.5 flex items-center justify-between gap-3">
          <CurrencyAmount
            :amount="holding.quantity"
            :currency="currency"
            hide-symbol
            class="min-w-0 truncate text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
          />
          <span
            v-if="holding.usdValue !== null"
            class="shrink-0 text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            {{ formatUsd(holding.usdValue) }}
          </span>
        </div>
        <div
          class="mt-2 h-1 overflow-hidden rounded-full bg-surface-light dark:bg-surface-dark"
          aria-hidden="true"
        >
          <div
            class="h-full rounded-full bg-primary"
            :style="{
              width: `${holding.share * 100}%`,
              backgroundColor: color ?? undefined,
            }"
          />
        </div>
      </RouterLink>
    </UCard>
  </section>
</template>
