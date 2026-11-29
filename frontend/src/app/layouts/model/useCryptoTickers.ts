import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useAccounts } from '@/entities/account/api';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import { hasCryptoBalances } from '@/entities/crypto/model/totalBalance';

/**
 * Справочник криптовалют на уровне раскладки: любой экран показывает «BTC», а не ключ валюты.
 * Пользователям без крипты запроса нет.
 */
export function useCryptoTickers() {
  const { userId } = useCurrentUser();
  const { accounts } = useAccounts(userId);
  return useCryptoCurrencies(userId, () =>
    hasCryptoBalances(accounts.value.flatMap((a) => a.balances)),
  );
}
