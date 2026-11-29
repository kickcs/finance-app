<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import { assignSegmentColors } from '@/entities/crypto';

defineEmits<{ open: []; dismiss: [] }>();

// Глифы вместо иконок из каталога: приглашение не должно ходить в сеть до того, как крипта появилась.
const COINS = [
  { id: 'bitcoin', glyph: '₿' },
  { id: 'ethereum', glyph: 'Ξ' },
  { id: 'tether', glyph: '₮' },
] as const;

// Те же фирменные цвета, что у полосы долей в виджете: после первой монеты карточка узнаётся.
const colors = assignSegmentColors(COINS.map((c) => c.id));
</script>

<template>
  <div
    data-testid="portfolio-invite"
    class="relative rounded-2xl border border-border-light bg-card-light dark:border-border-dark dark:bg-card-dark"
  >
    <button
      type="button"
      data-testid="portfolio-invite-open"
      class="invite-open flex w-full items-center gap-3 rounded-2xl py-3.5 pl-4 pr-12 text-left transition-colors hover:bg-surface-light/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 dark:hover:bg-surface-dark/60"
      @click="$emit('open')"
    >
      <span class="coin-stack flex shrink-0 items-center" aria-hidden="true">
        <span
          v-for="(coin, i) in COINS"
          :key="coin.id"
          class="coin grid size-7 place-items-center rounded-full text-body-sm font-bold leading-none text-white ring-2 ring-card-light dark:ring-card-dark"
          :class="i > 0 && '-ml-2'"
          :style="{ backgroundColor: colors.get(coin.id), zIndex: COINS.length - i, '--i': i }"
        >
          {{ coin.glyph }}
        </span>
      </span>

      <span class="min-w-0">
        <span
          class="block text-body font-semibold leading-snug text-text-primary-light dark:text-text-primary-dark"
        >
          Криптопортфель
        </span>
        <span
          class="block text-body-sm leading-snug text-text-secondary-light dark:text-text-secondary-dark"
        >
          Стоимость и прибыль
        </span>
      </span>
    </button>

    <button
      type="button"
      data-testid="portfolio-invite-dismiss"
      aria-label="Убрать с главной"
      class="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-text-tertiary-light transition-colors hover:bg-surface-light hover:text-text-secondary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 dark:text-text-tertiary-dark dark:hover:bg-surface-dark dark:hover:text-text-secondary-dark"
      @click="$emit('dismiss')"
    >
      <UIcon name="close" size="sm" />
    </button>
  </div>
</template>

<style scoped>
/* Монеты расходятся веером в ответ на касание — единственное движение карточки.
   Веер раскрывается влево, в отступ карточки: верхняя монета не наезжает на текст. */
.coin {
  transform: translateX(calc((var(--i) - 2) * var(--fan, 0px)));
  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.invite-open:hover .coin-stack,
.invite-open:active .coin-stack,
.invite-open:focus-visible .coin-stack {
  --fan: 5px;
}

@media (prefers-reduced-motion: reduce) {
  .coin {
    transition: none;
  }
}
</style>
