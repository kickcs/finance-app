import { computed } from 'vue';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useProfile } from '@/shared/api/composables/useProfile';
import { useExchangeRates } from '@/shared/api/composables/useExchangeRates';
import { useAccounts } from '@/entities/account/api';
import { sumBalances } from '@/entities/crypto/model/totalBalance';
import { useCryptoTickers } from './useCryptoTickers';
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

  const { convert, isLoading: ratesLoading } = useExchangeRates(currency);

  const hiddenAccountIds = computed<Set<string>>(
    () => new Set(profile.value?.dashboard_settings?.hidden_account_ids ?? []),
  );

  // Тот же итог, что на дашборде: крипта по курсу к USD, без курса — не входит.
  const { byCode: cryptoByCode, isLoading: cryptoLoading } = useCryptoTickers();

  const totalBalance = computed(() => {
    const visible = accounts.value.filter((a) => !hiddenAccountIds.value.has(a.id));
    return sumBalances(
      visible.flatMap((a) => a.balances),
      convert,
      cryptoByCode.value,
    ).total;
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
    isLoading: computed(() => accountsLoading.value || ratesLoading.value || cryptoLoading.value),
  };
}
