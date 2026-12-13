<script setup lang="ts">
import { computed } from 'vue';
import { UCard } from '@/shared/ui/card';
import { CurrencyAmount } from '@/shared/ui/amount';
import { vSharedElement } from '@/shared/lib/view-transition';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import ProfitBadge from '@/entities/crypto/ui/ProfitBadge.vue';
import { formatUsd, profitTone, PROFIT_TONE_TEXT, type PortfolioPosition } from '@/entities/crypto';
import type { PositionDisplay } from '../../model/positionDisplay';

const props = defineProps<{
  position: PortfolioPosition;
  display: PositionDisplay;
  isOpen: boolean;
}>();

const sharedId = computed(() => `portfolio-${props.position.id}`);
const realized = computed(() => props.position.realized_usd_profit);
const realizedTone = computed(() => profitTone(realized.value));
</script>

<template>
  <UCard variant="bordered" class="p-5" data-testid="currency-summary">
    <div class="flex items-center gap-3">
      <CryptoIcon
        v-shared-element="{ id: sharedId, part: 'icon' }"
        :src="position.icon_url"
        :symbol="position.symbol"
        :size="44"
      />
      <div class="min-w-0 flex-1">
        <p
          v-shared-element="{ id: sharedId, part: 'title' }"
          class="text-h3 font-bold text-text-primary-light dark:text-text-primary-dark"
        >
          {{ position.symbol }}
        </p>
        <p class="truncate text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
          {{ position.name }}
        </p>
      </div>
    </div>

    <div v-if="isOpen" class="mt-5 flex items-end justify-between gap-3">
      <div class="min-w-0">
        <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">Стоимость</p>
        <p
          v-shared-element="{ id: sharedId, part: 'amount' }"
          class="text-h2 font-bold tabular-nums text-text-primary-light dark:text-text-primary-dark"
        >
          {{ display.value ?? 'Нет курса' }}
        </p>
        <CurrencyAmount
          :amount="position.quantity"
          :currency="position.code"
          class="block truncate text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
        />
      </div>
      <ProfitBadge
        v-if="display.profit"
        :usd="display.profit.usd"
        :percent="display.profit.percent"
        class="shrink-0"
      />
      <span
        v-else-if="position.is_stablecoin"
        class="shrink-0 text-caption text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        Считается долларом
      </span>
    </div>
    <p v-else class="mt-4 text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
      Продано полностью
    </p>

    <div
      v-if="realized !== null"
      class="mt-4 flex items-center justify-between gap-3 border-t border-border-light pt-4 dark:border-border-dark"
      data-testid="currency-realized"
    >
      <div class="min-w-0">
        <p class="text-body-sm font-medium text-text-primary-light dark:text-text-primary-dark">
          Реализованная прибыль
        </p>
        <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
          {{ realized === 0 ? 'продаж ещё не было' : 'от продаж относительно средней цены' }}
        </p>
      </div>
      <span
        class="shrink-0 text-body font-semibold tabular-nums"
        :class="PROFIT_TONE_TEXT[realizedTone]"
      >
        {{ formatUsd(realized, { sign: true }) }}
      </span>
    </div>
  </UCard>
</template>
