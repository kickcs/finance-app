<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Конвертация нужна редко — чанк шторки грузится при первом открытии.
const ConversionSheet = lazyComponent(() => import('@/features/add-crypto/ui/ConversionSheet.vue'));
</script>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { RouterLink, useRouter, useRoute } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { UButton, UIcon, UCard, EmptyState, USpinner, NotFoundState } from '@/shared/ui';
import { AppHeader } from '@/widgets/header';
import { formatCurrency, getCurrencyLabel, isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { CurrencyAmount } from '@/shared/ui/amount';
import {
  useAccounts,
  getAccountTypeLabel,
  CreditCardSummary,
  accountDayTotal,
  dayTotalCurrency,
  type AccountWithBalances,
} from '@/entities/account';
import {
  VirtualGroupedTransactionList,
  TransactionGroupSkeleton,
  useInfiniteAccountTransactions,
  useGroupedTransactions,
  transactionsApi,
  transactionQueryKeys,
} from '@/entities/transaction';
import { useQuery } from '@tanstack/vue-query';
import { EditAccountDrawer, DeleteAccountModal, useEditAccount } from '@/features/edit-account';
import {
  EditTransactionModal,
  DeleteTransactionModal,
  useTransactionEditFlow,
} from '@/features/edit-transaction';
import { DivergenceNotice } from '@/features/reconcile-card';
import { AdjustBalanceModal, useAdjustBalance } from '@/features/adjust-balance';
import type { Account } from '@/shared/api/database.types';
import { goBackOr } from '@/app/router';
import { isHeldCrypto } from '@/features/add-crypto/model/places';
import { useProfile } from '@/shared/api';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { useLazyOverlay } from '@/shared/lib/hooks/useLazyOverlay';
import { vSharedElement } from '@/shared/lib/view-transition';

const router = useRouter();
const route = useRoute();
const { userId } = useCurrentUser();
const accountId = computed(() => route.params.id as string);
const sharedId = computed(() => `account-${accountId.value}`);

// Get user currency (profile-first, falls back to localStorage)
const { currency } = useUserCurrency();

// Profile for default account management
const { setDefaultAccount } = useProfile(userId);

const { accounts, isLoading } = useAccounts(userId);

const account = computed<AccountWithBalances | null>(() => {
  return accounts.value.find((a) => a.id === accountId.value) ?? null;
});

// Прибыль и средняя цена криптовалюты считаются по всем счетам — на странице «Портфель».
const hasCryptoBalance = computed(
  () => !!account.value?.balances.some((b) => !isFiatCurrencyCode(b.currency)),
);
// Конвертировать можно только то, что есть: криптовалюту с остатком.
const canConvert = computed(() => !!account.value?.balances.some(isHeldCrypto));

const conversion = useLazyOverlay();

// Account transactions with infinite scroll
const {
  transactions: accountTransactions,
  isLoading: isLoadingTransactions,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
} = useInfiniteAccountTransactions(accountId);

// Helper to get account name by id
function getAccountName(id: string | null): string {
  if (!id) return 'Счёт';
  const acc = accounts.value.find((a) => a.id === id);
  return acc?.name || 'Счёт';
}

const dayCurrency = computed(() => dayTotalCurrency(account.value?.balances, currency.value));

// Group transactions by date
const groupedTransactions = useGroupedTransactions(accountTransactions, {
  // API already returns transactions newest-first; preserve server order for groups
  sortGroups: false,
  // Within each group: sort by transaction time desc, then by created_at desc
  sortTransactions: (a, b) => {
    const timeA = new Date(a.date).getTime();
    const timeB = new Date(b.date).getTime();
    if (timeA !== timeB) return timeB - timeA;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  },
  computeTotal: (txs) => accountDayTotal(txs, accountId.value, dayCurrency.value),
});

// Edit account
const showEditAccountModal = ref(false);
const showDeleteAccountModal = ref(false);
const {
  isUpdating: isUpdatingAccount,
  isDeleting: isDeletingAccount,
  error: accountError,
  update: updateAccountFn,
  remove: removeAccountFn,
  isDefaultAccount,
} = useEditAccount(userId);

// Total transaction count for this account (lazy - only fetched when delete modal opens)
const { data: accountTransactionsCount, isLoading: isLoadingTransactionsCount } = useQuery({
  queryKey: computed(() => transactionQueryKeys.countByAccount(accountId.value)),
  queryFn: () => transactionsApi.countByAccount(accountId.value),
  enabled: computed(() => showDeleteAccountModal.value && !!accountId.value),
});

// Open delete modal (validation happens in useEditAccount.remove())
function openDeleteModal() {
  showDeleteAccountModal.value = true;
}

async function handleUpdateAccount(
  updates: Partial<Account>,
  debtByCurrency?: Record<string, number>,
) {
  if (!account.value) return;
  const success = await updateAccountFn(account.value.id, updates, { debtByCurrency });
  if (success) {
    showEditAccountModal.value = false;
  }
}

async function handleDeleteAccount() {
  if (!account.value) return;
  const success = await removeAccountFn(account.value.id);
  if (success) {
    showDeleteAccountModal.value = false;
    router.replace({ name: ROUTE_NAMES.ACCOUNTS });
  }
}

// Edit transaction
const {
  selectedTransaction,
  showEditModal: showEditTransactionModal,
  showDeleteModal: showDeleteTransactionModal,
  isUpdating: isUpdatingTransaction,
  isDeleting: isDeletingTransaction,
  editError: transactionError,
  handleTransactionClick,
  saveTransaction,
  handleDeleteClick: handleDeleteTransactionClick,
  handleDeleteTransaction,
  closeEditModal: closeEditTransactionModal,
} = useTransactionEditFlow(userId);

// Экран открывают и напрямую (push-уведомление, ссылка) — тогда истории нет,
// и просто «назад» уводил бы в никуда.
function goBack() {
  goBackOr({ name: ROUTE_NAMES.ACCOUNTS });
}

// Set as default account
const isSettingDefault = ref(false);
async function handleSetAsDefault() {
  if (!account.value) return;
  isSettingDefault.value = true;
  try {
    await setDefaultAccount(account.value.id);
  } finally {
    isSettingDefault.value = false;
  }
}

const showAdjustBalanceModal = ref(false);
const adjustBalanceCurrency = ref('');
const { adjustBalance, isAdjusting } = useAdjustBalance(() => userId.value);

function openAdjustBalance(balanceCurrency?: string) {
  adjustBalanceCurrency.value =
    balanceCurrency ?? account.value?.balances?.[0]?.currency ?? currency.value;
  showAdjustBalanceModal.value = true;
}

async function handleAdjustBalance(data: {
  accountId: string;
  targetBalance: number;
  currency: string;
  description: string;
}) {
  const success = await adjustBalance(data);
  if (success) {
    showAdjustBalanceModal.value = false;
  }
}
</script>

<template>
  <div
    class="h-full flex flex-col relative bg-background-light dark:bg-background-dark pb-28 lg:pb-8 overflow-y-auto"
  >
    <!-- Header -->
    <AppHeader :title="account?.name ?? 'Счёт'" show-back blur @back="goBack" />

    <!-- Content -->
    <main class="px-5 pt-8 pb-6">
      <!-- Loading State -->
      <div
        v-if="isLoading"
        class="flex items-center justify-center py-12"
        data-testid="account-loading"
      >
        <USpinner />
      </div>

      <!-- Not Found State -->
      <NotFoundState
        v-else-if="!account"
        message="Счёт не найден"
        data-testid="account-not-found"
      />

      <!-- Account Details -->
      <div v-else class="space-y-6" data-testid="account-detail">
        <DivergenceNotice :account-id="account.id" />

        <!-- Main Card -->
        <UCard v-shared-element="{ id: sharedId, part: 'card' }" class="p-5" variant="bordered">
          <div class="flex items-start gap-4 mb-6">
            <!-- Icon -->
            <div
              v-shared-element="{ id: sharedId, part: 'icon' }"
              class="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
              :style="{ backgroundColor: `${account.color}15` }"
            >
              <UIcon :name="account.icon" size="lg" :style="{ color: account.color }" />
            </div>

            <!-- Info -->
            <div class="flex-1 min-w-0 pt-1">
              <p
                v-shared-element="{ id: sharedId, part: 'title' }"
                class="text-xl font-bold text-text-primary-light dark:text-text-primary-dark line-clamp-2 break-words"
              >
                {{ account.name }}
              </p>
              <p
                class="text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark mt-0.5"
              >
                {{ getAccountTypeLabel(account.type) }}
              </p>
            </div>

            <!-- Default Account Star Action -->
            <button
              v-if="!isDefaultAccount(account.id)"
              class="shrink-0 w-10 h-10 -mt-1 -mr-1 rounded-xl flex items-center justify-center text-text-tertiary-light dark:text-text-tertiary-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
              :disabled="isSettingDefault"
              aria-label="Сделать по умолчанию"
              @click="handleSetAsDefault"
            >
              <UIcon name="star" size="md" :class="{ 'animate-pulse': isSettingDefault }" />
            </button>
            <div
              v-else
              class="shrink-0 w-10 h-10 -mt-1 -mr-1 rounded-xl flex items-center justify-center text-warning bg-warning/10"
              title="Счёт по умолчанию"
            >
              <UIcon name="star" size="md" filled />
            </div>
          </div>

          <!-- Credit Card Summary -->
          <div
            v-if="account.type === 'credit_card'"
            class="mt-6 pt-6 border-t border-border-light dark:border-border-dark"
          >
            <CreditCardSummary :account="account" />
          </div>

          <!-- Regular Balances -->
          <div v-else class="mt-6 pt-6 border-t border-border-light dark:border-border-dark">
            <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
              Баланс
            </span>
            <div class="mt-2 space-y-2">
              <div
                v-for="balance in account.balances"
                :key="balance.currency"
                class="flex justify-between items-center"
              >
                <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                  {{ getCurrencyLabel(balance.currency) }}
                </span>
                <div class="flex items-center gap-2">
                  <!-- Тикер уже подписан слева: повтор справа выталкивал сумму за край. -->
                  <CurrencyAmount
                    :amount="balance.balance"
                    :currency="balance.currency"
                    hide-symbol
                    class="text-xl font-bold text-text-primary-light dark:text-text-primary-dark"
                  />
                  <button
                    v-if="account.balances.length > 1"
                    class="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-text-tertiary-light dark:text-text-tertiary-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
                    aria-label="Скорректировать баланс"
                    @click="openAdjustBalance(balance.currency)"
                  >
                    <UIcon name="balance" size="xs" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div v-if="hasCryptoBalance" class="mt-4 flex gap-2">
            <RouterLink
              :to="{ name: ROUTE_NAMES.PORTFOLIO }"
              data-testid="account-portfolio-link"
              class="flex min-w-0 flex-1 items-center gap-3 rounded-xl bg-surface-light px-3 py-2.5 transition-opacity hover:opacity-80 dark:bg-surface-dark"
            >
              <UIcon name="candlestick_chart" size="sm" class="shrink-0 text-primary" />
              <span class="min-w-0 flex-1">
                <span
                  class="block text-sm font-medium text-text-primary-light dark:text-text-primary-dark"
                >
                  Портфель
                </span>
                <span
                  class="block truncate text-caption text-text-tertiary-light dark:text-text-tertiary-dark"
                >
                  Прибыль и средняя цена
                </span>
              </span>
              <UIcon
                name="chevron_right"
                size="sm"
                class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
              />
            </RouterLink>
            <button
              v-if="canConvert"
              type="button"
              class="flex shrink-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl bg-surface-light px-3 text-xs font-medium text-text-primary-light transition-opacity hover:opacity-80 dark:bg-surface-dark dark:text-text-primary-dark"
              data-testid="account-conversion"
              @click="conversion.open"
            >
              <UIcon name="currency_exchange" size="sm" class="text-primary" />
              Обмен
            </button>
          </div>

          <!-- Inline Actions -->
          <div class="flex gap-2 mt-4">
            <UButton variant="secondary" class="flex-1" @click="showEditAccountModal = true">
              <UIcon name="edit" size="sm" class="mr-1.5" />
              Изменить
            </UButton>
            <!-- У нескольких валют корректировка стоит у каждой строки баланса. -->
            <UButton
              v-if="account.balances.length <= 1"
              variant="icon"
              class="w-11 shrink-0 hover:bg-surface-light dark:hover:bg-surface-dark"
              aria-label="Скорректировать баланс"
              title="Скорректировать баланс"
              @click="openAdjustBalance()"
            >
              <UIcon name="balance" size="sm" />
            </UButton>
            <UButton
              variant="icon"
              class="!text-danger w-11 shrink-0 hover:bg-danger/10"
              @click="openDeleteModal"
            >
              <UIcon name="delete" size="sm" />
            </UButton>
          </div>
        </UCard>

        <UCard
          v-if="
            account.type === 'loan' &&
            (account.total_amount != null || account.interest_rate != null)
          "
          class="p-5"
        >
          <h3
            class="text-sm font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-3"
          >
            Параметры кредита
          </h3>
          <div class="space-y-2">
            <div v-if="account.total_amount != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Сумма кредита
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ formatCurrency(account.total_amount, account.balances?.[0]?.currency ?? 'UZS') }}
              </span>
            </div>
            <div v-if="account.interest_rate != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Ставка
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.interest_rate }}%
              </span>
            </div>
            <div v-if="account.monthly_payment != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Ежемесячный платёж
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{
                  formatCurrency(account.monthly_payment, account.balances?.[0]?.currency ?? 'UZS')
                }}
              </span>
            </div>
            <div v-if="account.start_date" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Дата начала
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.start_date }}
              </span>
            </div>
            <div v-if="account.end_date" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Дата окончания
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.end_date }}
              </span>
            </div>
          </div>
        </UCard>

        <UCard
          v-if="
            account.type === 'deposit' &&
            (account.interest_rate != null || account.maturity_date != null)
          "
          class="p-5"
        >
          <h3
            class="text-sm font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-3"
          >
            Параметры вклада
          </h3>
          <div class="space-y-2">
            <div v-if="account.interest_rate != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Ставка
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.interest_rate }}%
              </span>
            </div>
            <div v-if="account.maturity_date" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Дата окончания
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.maturity_date }}
              </span>
            </div>
            <div v-if="account.is_replenishable != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                Пополняемый
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.is_replenishable ? 'Да' : 'Нет' }}
              </span>
            </div>
            <div v-if="account.is_withdrawable != null" class="flex justify-between">
              <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                С возможностью снятия
              </span>
              <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                {{ account.is_withdrawable ? 'Да' : 'Нет' }}
              </span>
            </div>
          </div>
        </UCard>

        <!-- Transactions Section -->
        <div>
          <h2
            class="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark mb-4"
          >
            Транзакции
          </h2>

          <!-- Loading Transactions -->
          <div v-if="isLoadingTransactions && accountTransactions.length === 0" class="space-y-4">
            <TransactionGroupSkeleton :count="3" />
            <TransactionGroupSkeleton :count="2" />
          </div>

          <!-- Empty State -->
          <UCard v-else-if="accountTransactions.length === 0" variant="bordered" class="py-6">
            <EmptyState
              icon="receipt_long"
              title="Здесь пока пусто"
              description="Добавьте первую транзакцию по этому счету"
              :action="{
                label: 'Добавить',
                onClick: () => router.push({ name: ROUTE_NAMES.NEW_TRANSACTION }),
              }"
            />
          </UCard>

          <!-- Virtualized Transaction Groups -->
          <VirtualGroupedTransactionList
            v-else
            :groups="groupedTransactions"
            :currency="dayCurrency"
            :has-next-page="hasNextPage"
            :is-fetching-next-page="isFetchingNextPage"
            :get-account-name="getAccountName"
            height="min(calc(100dvh - 320px), 600px)"
            fit-content
            @load-more="fetchNextPage"
            @transaction-click="handleTransactionClick"
          />
        </div>
      </div>
    </main>

    <!-- Edit Account Drawer -->
    <EditAccountDrawer
      v-model="showEditAccountModal"
      :account="account"
      :is-updating="isUpdatingAccount"
      @confirm="handleUpdateAccount"
    />

    <!-- Delete Account Modal -->
    <DeleteAccountModal
      v-model="showDeleteAccountModal"
      :account="account"
      :transactions-count="accountTransactionsCount ?? 0"
      :is-loading-count="isLoadingTransactionsCount"
      :currency="currency"
      :is-deleting="isDeletingAccount"
      :error="accountError"
      @confirm="handleDeleteAccount"
    />

    <!-- Edit Transaction Modal -->
    <EditTransactionModal
      v-model="showEditTransactionModal"
      :transaction="selectedTransaction"
      :accounts="accounts"
      :currency="currency"
      :is-updating="isUpdatingTransaction"
      :error="transactionError"
      :on-save="saveTransaction"
      @saved="closeEditTransactionModal"
      @cancel="closeEditTransactionModal"
      @delete="handleDeleteTransactionClick"
    />

    <!-- Delete Transaction Modal -->
    <DeleteTransactionModal
      v-model="showDeleteTransactionModal"
      :transaction="selectedTransaction"
      :accounts="accounts"
      :currency="currency"
      :is-deleting="isDeletingTransaction"
      @confirm="handleDeleteTransaction"
    />

    <ConversionSheet
      v-if="conversion.requested.value && account"
      v-model="conversion.show.value"
      :account="account"
    />

    <!-- Adjust Balance Modal -->
    <AdjustBalanceModal
      v-model="showAdjustBalanceModal"
      :account="account"
      :currency="adjustBalanceCurrency"
      :is-loading="isAdjusting"
      @confirm="handleAdjustBalance"
    />
  </div>
</template>
