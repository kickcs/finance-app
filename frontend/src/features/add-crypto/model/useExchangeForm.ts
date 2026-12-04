import { computed, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { AccountWithBalances } from '@/entities/account';
import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import { formatCoinQuantity, type CryptoCatalogCoin } from '@/entities/crypto';
import { invalidateAccountRelated, invalidateTransactionRelated } from '@/shared/api/invalidation';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import { useToast } from '@/shared/lib/composables/useToast';
import { usdEstimateLine } from './addCryptoRules';
import {
  checkExchange,
  defaultGaveCurrency,
  exchangeableBalances,
  marketQuantity,
  quickAmount,
} from './exchangeRules';

/** Монета, которой нет в справочнике: тикер — из зарегистрированных символов, иконка — буквой. */
function bareCoin(code: string): CryptoCatalogCoin {
  const symbol = getCurrencySymbol(code);
  return { id: code.replace(/^CG:/, '').toLowerCase(), code, symbol, name: symbol, icon_url: '' };
}

/**
 * Обмен одной монеты на другую внутри места (USDT → BTC на Binance): перевод внутри счёта —
 * `to_account_id` тот же, валюты разные. «Получил» подставляется по рыночному курсу, пока его
 * не правили руками.
 */
export function useExchangeForm(
  userId: MaybeRefOrGetter<string | null>,
  account: MaybeRefOrGetter<AccountWithBalances | null>,
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { currencies, byCode } = useCryptoCurrencies(userId);

  // Пока не выбрано руками, монеты — по умолчанию и следуют за пришедшими данными.
  const pickedGave = ref<string | null>(null);
  const pickedGot = shallowRef<CryptoCatalogCoin | null>(null);
  const sentValue = ref(0);
  const manualReceived = ref(0);
  const receivedTouched = ref(false);
  const isSubmitting = ref(false);

  const held = computed(() => {
    const current = toValue(account);
    return current ? exchangeableBalances(current) : [];
  });

  const priceOf = (code: string) => byCode.value.get(code)?.usd_rate ?? null;
  const coinOf = (code: string): CryptoCatalogCoin => byCode.value.get(code) ?? bareCoin(code);

  const gaveCode = computed(() => {
    const picked = pickedGave.value;
    if (picked && held.value.some((b) => b.currency === picked)) return picked;
    return defaultGaveCurrency(held.value, priceOf);
  });
  const gaveCoin = computed(() => (gaveCode.value ? coinOf(gaveCode.value) : null));
  const gaveUsdPrice = computed(() => (gaveCode.value ? priceOf(gaveCode.value) : null));
  const available = computed(
    () => held.value.find((b) => b.currency === gaveCode.value)?.balance ?? 0,
  );

  /** Вписанная сумма — в этой монете: дальше монета не переключается вслед за курсами и остатками. */
  const sent = computed({
    get: () => sentValue.value,
    set: (value: number) => {
      if (value > 0) pickedGave.value ??= gaveCode.value;
      sentValue.value = value;
    },
  });

  const gaveOptions = computed(() => held.value.map((b) => coinOf(b.currency)));
  /** Остаток каждой монеты — справа в списке выбора и в подписи «есть …». */
  const gaveDetails = computed<Record<string, string>>(() =>
    Object.fromEntries(
      held.value.map((b) => [
        b.currency,
        formatCoinQuantity(b.balance, coinOf(b.currency).symbol, priceOf(b.currency), {
          compact: true,
        }),
      ]),
    ),
  );
  const availableLine = computed(() =>
    gaveCode.value ? `есть ${gaveDetails.value[gaveCode.value]}` : null,
  );

  // Монеты этого счёта первыми, затем справочник; отданную не предлагаем — это не обмен.
  const gotSuggestions = computed(() => {
    const seen = new Set<string>(gaveCode.value ? [gaveCode.value] : []);
    const result: CryptoCatalogCoin[] = [];
    for (const coin of [...gaveOptions.value, ...currencies.value]) {
      if (seen.has(coin.code)) continue;
      seen.add(coin.code);
      result.push(coin);
    }
    return result;
  });
  const gotCoin = computed(() => pickedGot.value ?? gotSuggestions.value[0] ?? null);
  const gotUsdPrice = computed(() => (gotCoin.value ? priceOf(gotCoin.value.code) : null));

  const autoReceived = computed(() =>
    marketQuantity(sent.value, gaveUsdPrice.value, gotUsdPrice.value),
  );
  /** Своя сумма после первой правки руками; до неё — рыночная оценка. */
  const received = computed({
    get: () => (receivedTouched.value ? manualReceived.value : autoReceived.value),
    set: (value: number) => {
      manualReceived.value = value;
      receivedTouched.value = true;
    },
  });

  /** Сумма относилась к прежней монете, поэтому сбрасывается. Совпала с «Получил» — меняем местами. */
  function selectGave(coin: CryptoCatalogCoin) {
    const previous = gaveCode.value;
    if (coin.code === previous) return;
    if (previous && gotCoin.value?.code === coin.code) pickedGot.value = coinOf(previous);
    pickedGave.value = coin.code;
    sent.value = 0;
    receivedTouched.value = false;
  }

  function selectGot(coin: CryptoCatalogCoin) {
    pickedGot.value = coin;
    receivedTouched.value = false;
  }

  function applyShare(fraction: number) {
    sent.value = quickAmount(available.value, fraction);
  }

  const check = computed(() =>
    checkExchange({
      sent: sent.value,
      gave: gaveCoin.value,
      gaveUsdPrice: gaveUsdPrice.value,
      received: received.value,
      got: gotCoin.value,
      gotUsdPrice: gotUsdPrice.value,
      available: available.value,
      placeName: toValue(account)?.name ?? '',
    }),
  );
  const seam = computed(() => check.value.seam);
  const canSubmit = computed(() => check.value.canSubmit && !!toValue(account));
  const usdEstimate = computed(() => usdEstimateLine(received.value, gotUsdPrice.value));

  function reset() {
    pickedGave.value = null;
    pickedGot.value = null;
    sentValue.value = 0;
    manualReceived.value = 0;
    receivedTouched.value = false;
  }

  async function invalidate(uid: string) {
    try {
      await Promise.all([
        invalidateTransactionRelated(queryClient, uid),
        invalidateAccountRelated(queryClient, uid),
      ]);
    } catch (e) {
      console.error('Failed to refresh after exchange:', e);
    }
  }

  async function submit(): Promise<boolean> {
    const current = toValue(account);
    const uid = toValue(userId);
    if (!canSubmit.value || !current || !uid || isSubmitting.value) return false;
    const gave = gaveCoin.value!;
    const got = gotCoin.value!;
    const amount = sent.value;
    const quantity = received.value;

    // Флаг держится до конца обновления кэша: шторка закрывается сразу после, и второй тап
    // в промежутке записал бы обмен дважды.
    isSubmitting.value = true;
    try {
      await transactionsApi.create({
        user_id: uid,
        account_id: current.id,
        category_id: CATEGORY_IDS.TRANSFER,
        type: 'transfer',
        amount,
        currency: gave.code,
        description: null,
        date: new Date().toISOString(),
        to_account_id: current.id,
        to_amount: quantity,
        to_currency: got.code,
      });
      await invalidate(uid);
      toast({
        title: 'Обмен записан',
        description: `${formatCoinQuantity(amount, gave.symbol, gaveUsdPrice.value, { compact: true })} → ${formatCoinQuantity(quantity, got.symbol, gotUsdPrice.value, { compact: true })}`,
        variant: 'success',
      });
      return true;
    } catch (error) {
      console.error('Failed to record exchange:', error);
      toast({ title: 'Ошибка', description: 'Не удалось записать обмен', variant: 'error' });
      return false;
    } finally {
      isSubmitting.value = false;
    }
  }

  return {
    // Состояние формы
    sent,
    received,
    isSubmitting,
    // Производное
    gaveCode,
    gaveCoin,
    gaveOptions,
    gaveDetails,
    available,
    availableLine,
    gotCoin,
    gotSuggestions,
    seam,
    canSubmit,
    usdEstimate,
    // Действия
    selectGave,
    selectGot,
    applyShare,
    reset,
    submit,
  };
}
