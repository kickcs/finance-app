import { computed, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import type { AccountWithBalances } from '@/entities/account';
import { useRecordEntry } from '@/entities/debt';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import {
  coinQuantityLabel,
  formatCoinQuantity,
  type CryptoCatalogCoin,
  type QuantityLabel,
} from '@/entities/crypto';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import type { RecordKey } from '@/shared/api/recordOnce';
import { useToast } from '@/shared/lib/composables/useToast';
import { usdEstimateLine } from './addCryptoRules';
import {
  checkConversion,
  defaultGaveCurrency,
  convertibleBalances,
  marketQuantity,
  quickAmount,
} from './conversionRules';
import { cryptoTransferPayload, refreshAfterCryptoRecord } from './cryptoTransfer';
import { availablePairs, type ExchangePair } from './exchangePairs';

export interface ConversionFormOptions {
  /** С какой валюты начать, если она есть в месте: экран монеты открывает обмен с неё. */
  initialGave?: MaybeRefOrGetter<string | null | undefined>;
  /** Последние пары, свежая первой: подставляют «отдал» и «получил» по умолчанию. */
  recentPairs?: MaybeRefOrGetter<readonly ExchangePair[]>;
}

/** Криптовалюта, которой нет в справочнике: тикер — из зарегистрированных символов, иконка — буквой. */
function bareCoin(code: string): CryptoCatalogCoin {
  const symbol = getCurrencySymbol(code);
  return { id: code.replace(/^CG:/, '').toLowerCase(), code, symbol, name: symbol, icon_url: '' };
}

/**
 * Конвертация внутри места (USDT → BTC на Binance): перевод на тот же счёт в другой валюте.
 * «Получил» идёт по рыночному курсу, пока его не правили руками.
 */
export function useConversionForm(
  userId: MaybeRefOrGetter<string | null>,
  account: MaybeRefOrGetter<AccountWithBalances | null>,
  options: ConversionFormOptions = {},
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { recordOperation } = useRecordEntry();
  const { currencies, byCode } = useCryptoCurrencies(userId);

  // Пока не выбрано руками, криптовалюты — по умолчанию и следуют за пришедшими данными.
  const pickedGave = ref<string | null>(null);
  const pickedGot = shallowRef<CryptoCatalogCoin | null>(null);
  const sentValue = ref(0);
  const manualReceived = ref(0);
  const receivedTouched = ref(false);
  const isSubmitting = ref(false);
  const recordKey: RecordKey = ref(null);

  const held = computed(() => {
    const current = toValue(account);
    return current ? convertibleBalances(current) : [];
  });

  const priceOf = (code: string) => byCode.value.get(code)?.usd_rate ?? null;
  const coinOf = (code: string): CryptoCatalogCoin => byCode.value.get(code) ?? bareCoin(code);

  const heldCodes = computed(() => held.value.map((b) => b.currency));
  const pairs = computed(() => availablePairs(toValue(options.recentPairs) ?? [], heldCodes.value));

  const gaveCode = computed(() => {
    const isHeld = (code: string | null | undefined): code is string =>
      !!code && heldCodes.value.includes(code);
    const picked = pickedGave.value;
    if (isHeld(picked)) return picked;
    const initial = toValue(options.initialGave);
    if (isHeld(initial)) return initial;
    return pairs.value[0]?.gave ?? defaultGaveCurrency(held.value, priceOf);
  });
  const gaveCoin = computed(() => (gaveCode.value ? coinOf(gaveCode.value) : null));
  const gaveUsdPrice = computed(() => (gaveCode.value ? priceOf(gaveCode.value) : null));
  const available = computed(
    () => held.value.find((b) => b.currency === gaveCode.value)?.balance ?? 0,
  );

  /** Сумма вписана в этой криптовалюте: дальше выбор не следует за курсами и остатками. */
  const sent = computed({
    get: () => sentValue.value,
    set: (value: number) => {
      if (value > 0) pickedGave.value ??= gaveCode.value;
      sentValue.value = value;
    },
  });

  const gaveOptions = computed(() => held.value.map((b) => coinOf(b.currency)));
  /** Остаток каждой криптовалюты — справа в списке выбора и в подписи «есть …». */
  const gaveDetails = computed<Record<string, QuantityLabel>>(() =>
    Object.fromEntries(
      held.value.map((b) => [
        b.currency,
        coinQuantityLabel(b.balance, coinOf(b.currency).symbol, priceOf(b.currency)),
      ]),
    ),
  );
  const availableLine = computed<QuantityLabel | null>(() => {
    const label = gaveCode.value ? gaveDetails.value[gaveCode.value] : undefined;
    return label ? { text: `есть ${label.text}`, title: label.title } : null;
  });

  // Сначала криптовалюты этого счёта, затем справочник; отданную не предлагаем.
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
  // Без выбора руками — то, на что эту валюту меняли последний раз.
  const gotCoin = computed(() => {
    if (pickedGot.value) return pickedGot.value;
    const lastGot = pairs.value.find((p) => p.gave === gaveCode.value)?.got;
    return lastGot ? coinOf(lastGot) : (gotSuggestions.value[0] ?? null);
  });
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

  /** Сумма относилась к прежней криптовалюте, поэтому сбрасывается. Совпала с «Получил» — меняем местами. */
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

  /** Повтор пары: обе валюты сразу, сумма начинается заново. */
  function applyPair(pair: ExchangePair) {
    selectGave(coinOf(pair.gave));
    selectGot(coinOf(pair.got));
  }

  function applyShare(fraction: number) {
    sent.value = quickAmount(available.value, fraction);
  }

  const check = computed(() =>
    checkConversion({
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
    recordKey.value = null;
  }

  async function submit(): Promise<boolean> {
    const current = toValue(account);
    const uid = toValue(userId);
    if (!canSubmit.value || !current || !uid || isSubmitting.value) return false;
    const gave = gaveCoin.value!;
    const got = gotCoin.value!;
    const amount = sent.value;
    const quantity = received.value;

    // Флаг держится до конца обновления кэша: второй тап в промежутке записал бы конвертацию дважды.
    isSubmitting.value = true;
    try {
      const { isAsWanted } = await recordOperation(
        recordKey,
        cryptoTransferPayload({
          userId: uid,
          fromAccountId: current.id,
          amount,
          currency: gave.code,
          toAccountId: current.id,
          toAmount: quantity,
          toCurrency: got.code,
          date: recordKey.value?.startedAt ?? new Date().toISOString(),
        }),
      );
      await refreshAfterCryptoRecord(queryClient, uid);
      if (!isAsWanted) return true;
      toast({
        title: 'Обмен записан',
        description: `${formatCoinQuantity(amount, gave.symbol, gaveUsdPrice.value, { compact: true })} → ${formatCoinQuantity(quantity, got.symbol, gotUsdPrice.value, { compact: true })}`,
        variant: 'success',
      });
      return true;
    } catch (error) {
      console.error('Failed to record conversion:', error);
      toast({ title: 'Не удалось записать обмен', variant: 'error' });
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
    pairs,
    seam,
    canSubmit,
    usdEstimate,
    // Действия
    selectGave,
    selectGot,
    applyPair,
    applyShare,
    reset,
    submit,
  };
}
