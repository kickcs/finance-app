import { computed, type MaybeRefOrGetter } from 'vue';
import { useExchangeRates } from '@/shared/api/composables/useExchangeRates';
import { hasCryptoBalances, sumBalances, type TotalBalance } from '../model/totalBalance';
import { useCryptoCurrencies } from './useCryptoCurrencies';

interface BalanceLike {
  currency: string;
  balance: number;
}

/**
 * Единственный способ сложить балансы в валюте пользователя: фиат по курсам, криптовалюта по
 * живому курсу к USD. Через `convert` крипта без курса посчиталась бы как одна единица валюты.
 */
export function useBalanceValuation(
  userId: MaybeRefOrGetter<string | null>,
  currency: MaybeRefOrGetter<string>,
  hasCrypto: MaybeRefOrGetter<boolean>,
) {
  const { convert, isLoading: ratesLoading } = useExchangeRates(currency);
  const { byCode, isLoading: cryptoLoading } = useCryptoCurrencies(userId, hasCrypto);

  function valueOf(balances: BalanceLike[]): TotalBalance {
    return sumBalances(balances, convert, byCode.value);
  }

  /** Стоимость счёта с криптовалютой; `null` — крипты нет или не у всей есть курс. */
  function cryptoValueOf(balances: BalanceLike[]): number | null {
    if (!hasCryptoBalances(balances)) return null;
    const value = valueOf(balances);
    return value.missingRates.length > 0 ? null : value.total;
  }

  return {
    valueOf,
    cryptoValueOf,
    convert,
    isLoading: computed(() => ratesLoading.value || cryptoLoading.value),
  };
}
