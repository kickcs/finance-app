<script setup lang="ts">
import { computed } from 'vue';
import { UCard } from '@/shared/ui/card';
import { formatPercentage } from '@/shared/lib/format/currency';
import { formatUsdPrice, PROFIT_TONE_TEXT } from '@/entities/crypto';
import type { PriceRuler } from '../model/priceRuler';

const props = defineProps<{
  ruler: PriceRuler;
  /** Изменение за сутки уже подписано; это рынок, а не прибыль, поэтому без цвета. */
  change24h: string | null;
  rateTime: string | null;
}>();

const FILL = { profit: 'bg-success/70', loss: 'bg-danger/70', flat: 'bg-neutral/50' } as const;

const percent = (at: number) => `${(at * 100).toFixed(2)}%`;
// Сдвиг подписи на ту же долю, что и её позиция: у краёв она прижимается к краю, а не вылезает.
const labelStyle = (at: number) => ({
  left: percent(at),
  transform: `translateX(-${percent(at)})`,
});

const span = computed(() => {
  const from = Math.min(props.ruler.averageAt, props.ruler.currentAt);
  const to = Math.max(props.ruler.averageAt, props.ruler.currentAt);
  return { left: percent(from), width: percent(to - from) };
});

const verdict = computed(() => {
  const { tone, changePercent, toBreakEvenPercent } = props.ruler;
  if (tone === 'flat') return 'Цена на уровне средней';
  if (tone === 'profit') return `Цена выше средней на ${formatPercentage(changePercent)}`;
  return `До прибыли цене нужно вырасти на ${formatPercentage(toBreakEvenPercent ?? 0)}`;
});
</script>

<template>
  <UCard variant="bordered" class="p-5" data-testid="price-ruler">
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
        Цена
      </h2>
      <p
        v-if="change24h || rateTime"
        class="text-caption tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        <span v-if="change24h" class="text-text-secondary-light dark:text-text-secondary-dark">
          {{ change24h }} за сутки
        </span>
        {{ change24h && rateTime ? ' · ' : '' }}{{ rateTime ? `на ${rateTime}` : '' }}
      </p>
    </div>

    <div class="relative mt-4 h-[76px]" aria-hidden="true">
      <p
        class="absolute top-0 whitespace-nowrap text-body-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
        :style="labelStyle(ruler.currentAt)"
      >
        Сейчас {{ formatUsdPrice(ruler.current) }}
      </p>

      <div
        class="absolute inset-x-0 top-[34px] h-2 rounded-full bg-surface-light dark:bg-surface-dark"
      >
        <div
          class="absolute inset-y-0 rounded-full"
          :class="FILL[ruler.tone]"
          :style="span"
          data-testid="price-ruler-span"
        />
      </div>

      <span
        class="absolute top-[30px] h-4 w-0.5 -translate-x-1/2 rounded-full bg-text-secondary-light dark:bg-text-secondary-dark"
        :style="{ left: percent(ruler.averageAt) }"
      />
      <span
        class="absolute top-[31px] size-3.5 -translate-x-1/2 rounded-full border-2 border-text-primary-light bg-card-light dark:border-text-primary-dark dark:bg-card-dark"
        :style="{ left: percent(ruler.currentAt) }"
      />

      <p
        class="absolute bottom-0 whitespace-nowrap text-caption tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
        :style="labelStyle(ruler.averageAt)"
      >
        Средняя {{ formatUsdPrice(ruler.average) }}
      </p>
    </div>

    <p class="mt-3 text-body-sm font-medium" :class="PROFIT_TONE_TEXT[ruler.tone]">
      {{ verdict }}
    </p>
    <!-- Экранному чтению линейка не нужна: обе цены и вывод уже есть текстом. -->
    <p class="sr-only">
      Средняя цена покупки {{ formatUsdPrice(ruler.average) }}, сейчас
      {{ formatUsdPrice(ruler.current) }}.
    </p>
  </UCard>
</template>
