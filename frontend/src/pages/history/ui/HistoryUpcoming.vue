<script setup lang="ts">
import { formatCurrency, COMPACT_FORMAT } from '@/shared/lib/format/currency';
import { formatDateGroup } from '@/shared/lib/format/date';
import {
  SubscriptionIcon,
  daysUntilBilling,
  formatBillingCountdown,
  type RecurringSubscription,
} from '@/entities/recurring-subscription';

const props = defineProps<{
  subscriptions: RecurringSubscription[];
  getAccountName: (id: string | null) => string;
}>();

const emit = defineEmits<{
  select: [id: string];
  viewAll: [];
}>();

function meta(sub: RecurringSubscription): string {
  const date = formatDateGroup(sub.billing_date);
  const account = props.getAccountName(sub.account_id);
  return account ? `${date}, ${account}` : date;
}
</script>

<template>
  <!-- pb, а не margin: высоту блока меряет виртуальный список, и внешний отступ он бы не увидел -->
  <section data-testid="history-upcoming" aria-labelledby="history-upcoming-title" class="pb-2">
    <!-- Заголовок как у дня ленты, только справа вместо итога — переход ко всем подпискам -->
    <div class="h-8 flex items-end gap-2 px-1 pb-1">
      <h2
        id="history-upcoming-title"
        class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark"
      >
        Скоро
      </h2>
      <span class="flex-1 h-px bg-border-light dark:bg-border-dark" aria-hidden="true" />
      <button
        type="button"
        data-testid="history-upcoming-all"
        class="text-xs font-semibold text-primary rounded hover:text-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        @click="emit('viewAll')"
      >
        Все подписки
      </button>
    </div>

    <!-- Пунктир и серые суммы: денег ещё не списали. Цвет пунктира текстовый: border-токен
         один, тот же, что у карточек, и пунктир в нём почти не виден. -->
    <ul
      class="overflow-hidden rounded-2xl border border-dashed border-text-tertiary-light/40 dark:border-text-tertiary-dark/50"
    >
      <li v-for="(sub, i) in subscriptions" :key="sub.id" class="relative">
        <button
          type="button"
          data-testid="history-upcoming-row"
          class="w-full flex items-center gap-3 p-3 text-left transition-colors duration-150 hover:bg-surface-light dark:hover:bg-surface-dark active:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary focus-visible:outline-none"
          @click="emit('select', sub.id)"
        >
          <!-- Плитка как у операций ленты: тот же размер и бледная подложка -->
          <SubscriptionIcon
            :icon="sub.icon"
            :color="sub.color"
            tint="12"
            class="w-9 h-9 rounded-lg"
          />

          <div class="flex-1 min-w-0">
            <p
              class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate"
            >
              {{ sub.name }}
            </p>
            <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark truncate">
              {{ meta(sub) }}
            </p>
          </div>

          <div class="text-right shrink-0">
            <p
              class="text-sm font-semibold text-text-secondary-light dark:text-text-secondary-dark"
            >
              -{{ formatCurrency(sub.amount, sub.currency, COMPACT_FORMAT) }}
            </p>
            <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
              {{ formatBillingCountdown(daysUntilBilling(sub.billing_date)) }}
            </p>
          </div>
        </button>

        <!-- Волосяной разделитель по левому краю текста, как в карточке дня -->
        <span
          v-if="i > 0"
          aria-hidden="true"
          class="pointer-events-none absolute top-0 left-[3.75rem] right-3 h-px bg-border-light dark:bg-border-dark"
        />
      </li>
    </ul>
  </section>
</template>
