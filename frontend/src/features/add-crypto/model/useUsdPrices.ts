import { toValue, type MaybeRefOrGetter } from 'vue';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import { useExchangeRates } from '@/shared/api/composables/useExchangeRates';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { fiatUsdPrice } from './addCryptoRules';

/** Цена единицы любой валюты в USD: криптовалюта — из справочника, фиат — по курсам основной. */
export function useUsdPrices(options: {
  userId: MaybeRefOrGetter<string | null>;
  baseCurrency: MaybeRefOrGetter<string>;
  /** Выключено — справочник и курсы не запрашиваются. */
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const enabled = () => toValue(options.enabled) ?? true;
  const { currencies, byCode } = useCryptoCurrencies(options.userId, enabled);
  const { rates } = useExchangeRates(() => (enabled() ? toValue(options.baseCurrency) : ''));

  function usdPriceOf(currency: string): number | null {
    if (!isFiatCurrencyCode(currency)) return byCode.value.get(currency)?.usd_rate ?? null;
    return fiatUsdPrice(currency, toValue(options.baseCurrency), rates.value);
  }

  return { currencies, byCode, usdPriceOf };
}
