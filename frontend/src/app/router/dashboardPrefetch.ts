import { queryClient } from '@/shared/api/queryClient';
import { profileQueryKeys } from '@/shared/api/queryKeys';
import { accountQueryKeys } from '@/entities/account';
import { debtQueryKeys } from '@/entities/debt';
import { DEFAULT_CURRENCY } from '@/entities/currency';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';

/**
 * Fire-and-forget prefetch of dashboard data.
 * Called from router guard so API calls run in parallel with page chunk download.
 * If any prefetch fails, Dashboard composables will fetch as usual.
 */
export function prefetchDashboardData(userId: string) {
  const currency = localStorage.getItem(STORAGE_KEYS.SELECTED_CURRENCY) || DEFAULT_CURRENCY;

  // Dynamically import API modules to avoid adding them to the router chunk
  import('@/entities/account/api/accountsApi').then(({ accountsApi }) => {
    queryClient.prefetchQuery({
      queryKey: accountQueryKeys.list(userId),
      queryFn: () => accountsApi.getAllWithBalances(userId),
    });
  });

  import('@/entities/debt/api/debtsApi').then(({ debtsApi }) => {
    queryClient.prefetchQuery({
      queryKey: debtQueryKeys.list(userId, 'active'),
      queryFn: () => debtsApi.getAll('active'),
    });
  });

  import('@/shared/api/services/profileApi').then(({ profileApi }) => {
    queryClient.prefetchQuery({
      queryKey: profileQueryKeys.detail(userId),
      queryFn: () => profileApi.getById(userId),
    });
  });

  import('@/shared/api/services/exchangeRatesApi').then(({ exchangeRatesApi }) => {
    queryClient.prefetchQuery({
      queryKey: ['exchangeRates', currency],
      queryFn: () => exchangeRatesApi.getRates(currency),
    });
  });
}
