<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Портфель нужен только владельцам криптовалюты — его чанк грузится, когда строка показана.
const HomePortfolioLine = lazyComponent(() => import('./HomePortfolioLine.vue'));
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import type { AccountWithBalances } from '@/entities/account/model/types';
import { formatCurrency, getCurrencySymbol } from '@/shared/lib/format/currency';
import { pluralize } from '@/shared/lib/format/pluralize';
import { cn } from '@/shared/lib/utils';
import { armSharedElement, vSharedElement } from '@/shared/lib/view-transition';
import { describeAccountLine } from '../../model/accountLine';
import { useDashboardContext } from '../../model/dashboardContext';
import HomeLine from './HomeLine.vue';
import './homeEntrance.css';

defineProps<{
  showAccounts: boolean;
  /** Первый вход за сессию: число поднимается, счета прописываются сверху вниз. */
  entrance?: boolean;
}>();

const {
  totalBalance,
  totalBalanceNote,
  currency,
  visibleAccounts,
  hiddenAccountCount,
  hasCrypto,
  accountValue,
  isHidden,
  accountsLoading,
  ratesLoading,
  userId,
  nav,
} = useDashboardContext();

// Числу нужны только счета и курсы: аналитика месяца ему не нужна, ждать её незачем.
const heroLoading = computed(() => accountsLoading.value || ratesLoading.value);

const heroNumber = computed(() =>
  isHidden.value
    ? '••••••'
    : formatCurrency(totalBalance.value, currency.value, { showSymbol: false }),
);
const unit = computed(() => getCurrencySymbol(currency.value));
// Доллар и фунт пишутся перед числом, сум и рубль — после.
const unitFirst = computed(() => /^[^\d\s+\-−]/.test(formatCurrency(1, currency.value)));

// Пороги в символах: цифры моноширинные (tabular-nums), длина строки предсказывает ширину.
const heroSizeClass = computed(() => {
  const len = heroNumber.value.length;
  if (len <= 11) return 'text-display';
  if (len <= 14) return 'text-h1';
  return 'text-h2';
});

const lines = computed(() =>
  visibleAccounts.value.map((account) => ({
    account,
    ...describeAccountLine(account, {
      currency: currency.value,
      value: accountValue(account),
      hidden: isHidden.value,
    }),
  })),
);

const hiddenLabel = computed(() => {
  const n = hiddenAccountCount.value;
  return `Ещё ${n} ${pluralize(n, 'счёт', 'счёта', 'счетов')}`;
});

function openAccount(account: AccountWithBalances) {
  armSharedElement(`account-${account.id}`);
  nav.toAccount(account);
}

function openAccounts() {
  armSharedElement('total-balance');
  nav.toAccounts();
}
</script>

<template>
  <div>
    <Skeleton v-if="heroLoading" class="h-10 w-[220px] max-w-full rounded-xl" />
    <button
      v-else
      v-shared-element="{ id: 'total-balance', part: 'amount' }"
      type="button"
      data-testid="home-balance"
      :aria-label="`Баланс ${isHidden ? 'скрыт' : `${heroNumber} ${unit}`}, открыть счета`"
      :class="
        cn(
          'flex max-w-full items-baseline gap-2 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          entrance && 'home-entrance-hero',
        )
      "
      @click="openAccounts"
    >
      <span
        v-if="unitFirst"
        class="text-body-lg leading-none font-medium text-text-secondary-light dark:text-text-secondary-dark"
      >
        {{ unit }}
      </span>
      <span
        :class="
          cn(
            heroSizeClass,
            'min-w-0 truncate font-bold leading-none tracking-[-0.03em] tabular-nums text-text-primary-light dark:text-text-primary-dark',
          )
        "
      >
        {{ heroNumber }}
      </span>
      <span
        v-if="!unitFirst"
        class="shrink-0 text-h3 leading-none font-medium text-text-secondary-light dark:text-text-secondary-dark"
      >
        {{ unit }}
      </span>
    </button>
    <p
      v-if="totalBalanceNote && !heroLoading"
      data-testid="balance-note"
      class="mt-1.5 text-body-sm text-text-tertiary-light dark:text-text-tertiary-dark"
    >
      {{ totalBalanceNote }}
    </p>

    <template v-if="showAccounts">
      <div v-if="accountsLoading" class="mt-4 space-y-3 pl-4" aria-hidden="true">
        <Skeleton v-for="i in 3" :key="i" class="h-5 w-full rounded-md" />
      </div>

      <button
        v-else-if="visibleAccounts.length === 0 && hiddenAccountCount === 0"
        type="button"
        class="mt-3 text-body-sm font-medium text-primary"
        @click="nav.toNewAccount"
      >
        Добавить первый счёт
      </button>

      <template v-else>
        <ul data-testid="home-accounts" :class="cn('mt-4', entrance && 'home-entrance-write')">
          <HomeLine
            v-for="line in lines"
            :key="line.account.id"
            :name="line.account.name"
            :meta="line.meta"
            :amount="line.amount"
            :stripe-class="line.isCardDebt ? 'border-danger' : undefined"
            :amount-class="line.isCardDebt ? 'text-danger' : undefined"
            :shared="{ id: `account-${line.account.id}`, part: 'title' }"
            @click="openAccount(line.account)"
          />
          <HomePortfolioLine
            v-if="hasCrypto"
            :user-id="userId"
            :hidden="isHidden"
            @open="nav.toPortfolio"
          />
        </ul>
        <button
          v-if="hiddenAccountCount > 0"
          type="button"
          class="mt-2 ml-4 text-body-sm text-primary"
          @click="nav.toAccounts"
        >
          {{ hiddenLabel }}
        </button>
      </template>
    </template>
  </div>
</template>
