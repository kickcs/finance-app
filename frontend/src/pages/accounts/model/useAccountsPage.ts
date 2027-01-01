import { ref, computed, watch, toValue, type MaybeRefOrGetter } from 'vue';
import { useRouter } from 'vue-router';
import { useQuery } from '@tanstack/vue-query';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { useHaptics } from '@/shared/lib/haptics';
import {
  useAccounts,
  sumCreditCardDebtByCurrency,
  type AccountWithBalances,
} from '@/entities/account';
import { useEditAccount } from '@/features/edit-account';
import { useAdjustBalance } from '@/features/adjust-balance';
import { transactionsApi, transactionQueryKeys } from '@/entities/transaction';
import { describeTotalBalance, hasCryptoBalances, useBalanceValuation } from '@/entities/crypto';
import type { Account } from '@/shared/api/database.types';

/**
 * Вся логика Счетов, общая для мобильной и десктопной страниц: запросы счетов
 * и балансов, конвертация валют, drag-переупорядочивание, состояния модалок
 * редактирования/удаления.
 *
 * Кто выбран (`selectedAccountId`) страница решает сама — на мобиле выбора нет
 * (клик ведёт на отдельный маршрут `/accounts/:id`), на десктопе он хранится в
 * query-параметре URL. Поэтому композабл принимает id геттером снаружи, а не
 * держит его как собственное состояние.
 */
export function useAccountsPage(selectedAccountId: MaybeRefOrGetter<string | null> = () => null) {
  const router = useRouter();
  const { trigger } = useHaptics();

  const { userId } = useCurrentUser();

  // Get user currency (profile-first, falls back to localStorage)
  const { currency } = useUserCurrency();

  // Use real data from API
  const { accounts, totalBalancesByCurrency, isLoading, reorderAccounts, refetch } =
    useAccounts(userId);

  const allBalances = computed(() => accounts.value.flatMap((a) => a.balances));
  const hasCrypto = computed(() => hasCryptoBalances(allBalances.value));
  const { valueOf, cryptoValueOf } = useBalanceValuation(userId, currency, hasCrypto);

  // Local mutable list for draggable (mobile only, harmless if unused)
  const localAccounts = ref<AccountWithBalances[]>([]);

  watch(
    accounts,
    (accs) => {
      localAccounts.value = [...accs];
    },
    { immediate: true },
  );

  // Тот же итог, что на главной: крипта по живому курсу, без курса — не входит.
  const balanceSummary = computed(() => valueOf(allBalances.value));
  const totalBalance = computed(() => balanceSummary.value.total);
  const totalBalanceNote = computed(() => describeTotalBalance(balanceSummary.value));

  // Долг по кредиткам считается отдельно от итога: в «Общем балансе» он уже
  // вычтен (баланс карты отрицательный), а строка под ним объясняет, за счёт
  // чего итог просел.
  const creditCardDebt = computed(
    () =>
      valueOf(
        Object.entries(sumCreditCardDebtByCurrency(accounts.value)).map(([currency, balance]) => ({
          currency,
          balance,
        })),
      ).total,
  );

  function accountValue(account: AccountWithBalances): number | null {
    return cryptoValueOf(account.balances);
  }

  function handleAddAccount() {
    router.push({ name: ROUTE_NAMES.NEW_ACCOUNT });
  }

  function handleDragStart() {
    trigger('selection');
  }

  async function handleDragEnd() {
    const accountIds = localAccounts.value.map((a) => a.id);
    try {
      await reorderAccounts(accountIds);
    } catch (error) {
      console.error('Failed to reorder accounts:', error);
    }
  }

  /**
   * Клавиатурная альтернатива перетаскиванию: ручка drag реагирует на стрелки.
   * Ищем позицию по id, а не по индексу из слота vuedraggable — список между
   * рендером слота и нажатием мог переехать (drag, рефетч, оптимистик).
   */
  function moveAccount(accountId: string, delta: -1 | 1) {
    const from = localAccounts.value.findIndex((a) => a.id === accountId);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= localAccounts.value.length) return;

    const next = [...localAccounts.value];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    localAccounts.value = next;

    trigger('selection');
    void handleDragEnd();
  }

  async function handleRefresh() {
    await refetch();
  }

  // ─── Edit / Delete account (desktop detail panel) ─────────────────────
  const selectedAccount = computed<AccountWithBalances | null>(() => {
    const id = toValue(selectedAccountId);
    if (!id) return null;
    return accounts.value.find((a) => a.id === id) ?? null;
  });

  const showEditAccountModal = ref(false);
  const showDeleteAccountModal = ref(false);
  const {
    isUpdating: isUpdatingAccount,
    isDeleting: isDeletingAccount,
    error: accountError,
    update: updateAccountFn,
    remove: removeAccountFn,
  } = useEditAccount(userId);

  // Total transaction count for the selected account (lazy - only fetched when delete modal opens)
  const { data: accountTransactionsCount, isLoading: isLoadingTransactionsCount } = useQuery({
    queryKey: computed(() => transactionQueryKeys.countByAccount(toValue(selectedAccountId) ?? '')),
    queryFn: () => transactionsApi.countByAccount(toValue(selectedAccountId)!),
    enabled: computed(() => showDeleteAccountModal.value && !!toValue(selectedAccountId)),
  });

  function openEditModal() {
    showEditAccountModal.value = true;
  }

  function openDeleteModal() {
    showDeleteAccountModal.value = true;
  }

  async function handleUpdateAccount(
    updates: Partial<Account>,
    debtByCurrency?: Record<string, number>,
  ) {
    if (!selectedAccount.value) return false;
    const success = await updateAccountFn(selectedAccount.value.id, updates, { debtByCurrency });
    if (success) {
      showEditAccountModal.value = false;
    }
    return success;
  }

  async function handleDeleteAccount() {
    if (!selectedAccount.value) return false;
    const success = await removeAccountFn(selectedAccount.value.id);
    if (success) {
      showDeleteAccountModal.value = false;
    }
    return success;
  }

  // ─── Корректировка баланса ────────────────────────────────────────────
  // Тост неудачной конвертации в кредитку отправляет пользователя именно сюда,
  // поэтому кнопка нужна и на десктопе, а не только на экране счёта.
  const showAdjustBalanceModal = ref(false);
  const adjustBalanceCurrency = ref('');
  const { adjustBalance, isAdjusting: isAdjustingBalance } = useAdjustBalance(() => userId.value);

  function openAdjustBalance(balanceCurrency?: string) {
    adjustBalanceCurrency.value =
      balanceCurrency ?? selectedAccount.value?.balances?.[0]?.currency ?? currency.value;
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
    return success;
  }

  return {
    userId,
    currency,
    accounts,
    isLoading,
    hasCrypto,
    totalBalance,
    totalBalanceNote,
    accountValue,
    creditCardDebt,
    totalBalancesByCurrency,
    localAccounts,
    handleAddAccount,
    handleDragStart,
    handleDragEnd,
    handleRefresh,
    moveAccount,
    selectedAccount,
    showEditAccountModal,
    showDeleteAccountModal,
    isUpdatingAccount,
    isDeletingAccount,
    accountError,
    accountTransactionsCount,
    isLoadingTransactionsCount,
    showAdjustBalanceModal,
    adjustBalanceCurrency,
    isAdjustingBalance,
    openEditModal,
    openDeleteModal,
    openAdjustBalance,
    handleUpdateAccount,
    handleDeleteAccount,
    handleAdjustBalance,
  };
}
