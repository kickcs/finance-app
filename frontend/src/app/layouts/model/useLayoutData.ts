import { computed } from 'vue';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useProfile } from '@/shared/api/composables/useProfile';
import { useAccounts } from '@/entities/account/api';
import { useBalanceValuation } from '@/entities/crypto/api/useBalanceValuation';
import { hasCryptoBalances } from '@/entities/crypto/model/totalBalance';
import { useLocalStorage } from '@vueuse/core';
import { getGreeting } from '@/shared/lib/format/greeting';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';

export function useLayoutData() {
  const { userId } = useCurrentUser();
  const { profile } = useProfile(userId);
  const { accounts, isLoading: accountsLoading } = useAccounts(userId);

  const currency = computed(() => profile.value?.currency ?? 'USD');
  const userName = computed(() => profile.value?.name ?? '');
  const greeting = getGreeting();

  const hiddenAccountIds = computed<Set<string>>(
    () => new Set(profile.value?.dashboard_settings?.hidden_account_ids ?? []),
  );

  // Тот же итог, что на дашборде: крипта по курсу к USD, без курса — не входит.
  const { valueOf, isLoading: valuationLoading } = useBalanceValuation(userId, currency, () =>
    hasCryptoBalances(accounts.value.flatMap((a) => a.balances)),
  );

  const totalBalance = computed(() => {
    const visible = accounts.value.filter((a) => !hiddenAccountIds.value.has(a.id));
    return valueOf(visible.flatMap((a) => a.balances)).total;
  });

  const isHidden = useLocalStorage(STORAGE_KEYS.BALANCE_HIDDEN, false);

  function toggleHidden() {
    isHidden.value = !isHidden.value;
  }

  return {
    userId,
    userName,
    greeting,
    currency,
    totalBalance,
    isHidden,
    toggleHidden,
    isLoading: computed(() => accountsLoading.value || valuationLoading.value),
  };
}
