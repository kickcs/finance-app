<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { cn } from '@/shared/lib/utils';
import { formatCurrency, COMPACT_FORMAT } from '@/shared/lib/format/currency';
import { isOpenPosition, portfolioTotal, useCryptoPortfolio } from '@/entities/crypto';
import { ACCOUNT_DRAG_HANDLE_BOX } from './dragHandle';

const props = defineProps<{
  userId: string | null;
  /** Крипта на счетах; без неё портфель не запрашиваем, как и на главной. */
  hasCrypto: boolean;
}>();

defineEmits<{ open: [] }>();

const MAX_SYMBOLS = 3;

const { portfolio, error } = useCryptoPortfolio(() => (props.hasCrypto ? props.userId : null));

const openPositions = computed(() => portfolio.value?.positions.filter(isOpenPosition) ?? []);

// Держателю пустую строку не показываем, пока портфель не пришёл.
const isLoading = computed(() => props.hasCrypto && !portfolio.value && !error.value);
const isEmpty = computed(
  () => !props.hasCrypto || (!!portfolio.value && openPositions.value.length === 0),
);

const meta = computed(() => {
  const symbols = openPositions.value.map((p) => p.symbol);
  if (symbols.length === 0) return 'Криптовалюта по текущему курсу';
  const shown = symbols.slice(0, MAX_SYMBOLS).join(', ');
  const rest = symbols.length - MAX_SYMBOLS;
  return rest > 0 ? `${shown} и ещё ${rest}` : shown;
});

// Если курса нет ни у одной монеты, ноль был бы ложной стоимостью.
const amount = computed(() => {
  const value = portfolio.value;
  if (!value || !openPositions.value.some((p) => p.usd_value !== null)) return null;
  const total = portfolioTotal(value);
  return formatCurrency(total.amount, total.currency, COMPACT_FORMAT);
});
</script>

<template>
  <Skeleton
    v-if="isLoading"
    data-testid="accounts-portfolio-skeleton"
    class="h-[76px] w-full rounded-xl"
  />
  <button
    v-else
    type="button"
    data-testid="accounts-portfolio-row"
    :class="
      cn(
        'w-full min-w-0 flex items-stretch rounded-xl border text-left',
        'border-border-light dark:border-border-dark hover:bg-surface-light dark:hover:bg-surface-dark',
        'transition-[background-color,transform] duration-150 active:scale-[0.99]',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset',
        isEmpty ? 'border-dashed bg-transparent' : 'bg-card-light dark:bg-card-dark',
      )
    "
    @click="$emit('open')"
  >
    <!-- Невидимая ручка и отступ карточки счёта (p-4 !pl-2): иконки встают в одну колонку со счетами. -->
    <span :class="cn(ACCOUNT_DRAG_HANDLE_BOX, 'invisible')" aria-hidden="true">
      <UIcon name="drag_indicator" size="sm" />
    </span>

    <div class="flex-1 min-w-0 flex items-center gap-3 p-4 pl-2">
      <div
        class="shrink-0 w-10 h-10 rounded-lg flex items-center justify-center bg-primary-light text-primary"
      >
        <UIcon name="candlestick_chart" size="md" />
      </div>

      <div class="flex-1 min-w-0">
        <p class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate">
          Портфель
        </p>
        <p
          data-testid="accounts-portfolio-meta"
          class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark truncate"
        >
          {{ meta }}
        </p>
      </div>

      <p
        v-if="amount"
        data-testid="accounts-portfolio-amount"
        class="shrink-0 max-w-[42%] truncate text-right text-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ amount }}
      </p>

      <UIcon
        name="chevron_right"
        size="sm"
        class="shrink-0 -mr-1 text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </div>
  </button>
</template>
