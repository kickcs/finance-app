import { computed, ref, shallowRef, type MaybeRefOrGetter, type Ref } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import {
  checkTransfer,
  importMoment,
  usdEstimateLine,
} from '@/features/add-crypto/model/addCryptoRules';
import { cryptoTransferPayload } from '@/features/add-crypto/model/cryptoTransfer';
import {
  defaultPlaceChoice,
  resolvePlaceTarget,
  type PlaceChoice,
} from '@/features/add-crypto/model/places';
import {
  useCryptoRecordSubmit,
  type CryptoRecordResult,
} from '@/features/add-crypto/model/useCryptoRecordSubmit';
import { useUsdPrices } from '@/features/add-crypto/model/useUsdPrices';
import { placeNote } from './cryptoPurchase';

/** Откуда ушли деньги: счёт и валюта из формы страницы, общие с обычными типами. */
export interface CryptoPurchaseSource {
  accountId: string | null;
  currency: string;
}

type ConfirmImported = Parameters<typeof useCryptoRecordSubmit>[0]['confirmImported'];

/** USDT по id каталога, а не по тикеру: тикер «USDT» носят и чужие токены (ADR 0004). */
const DEFAULT_COIN_ID = 'tether';

/**
 * «Покупка криптовалюты» на подтверждении импорта: перевод со счёта уведомления на счёт места,
 * который заодно закрывает уведомление.
 */
export function useImportCryptoPurchase(options: {
  userId: MaybeRefOrGetter<string | null>;
  baseCurrency: MaybeRefOrGetter<string>;
  accounts: Ref<AccountWithBalances[]>;
  source: () => CryptoPurchaseSource;
  /** Справочник и курсы нужны только в этом режиме — до него их не запрашиваем. */
  active: MaybeRefOrGetter<boolean>;
  confirmImported: ConfirmImported;
}) {
  const { accounts } = options;
  const { currencies, usdPriceOf } = useUsdPrices({
    userId: options.userId,
    baseCurrency: options.baseCurrency,
    enabled: options.active,
  });
  const recorder = useCryptoRecordSubmit({
    userId: options.userId,
    confirmImported: options.confirmImported,
  });

  /** Сумма списания, если банк её не прислал; иначе она из уведомления. */
  const sent = ref(0);
  const received = ref(0);
  const otherName = ref('');
  // Пока не выбрано руками, место и криптовалюта — по умолчанию и следуют за пришедшими данными.
  const pickedPlace = shallowRef<PlaceChoice | null>(null);
  const pickedCoin = shallowRef<CryptoCatalogCoin | null>(null);

  const place = computed<PlaceChoice | null>({
    get: () => pickedPlace.value ?? defaultPlaceChoice(accounts.value),
    set: (value) => (pickedPlace.value = value),
  });

  const defaultCoin = computed(
    () => currencies.value.find((c) => c.id === DEFAULT_COIN_ID) ?? null,
  );
  const coin = computed<CryptoCatalogCoin | null>({
    get: () => pickedCoin.value ?? defaultCoin.value,
    set: (value) => (pickedCoin.value = value),
  });

  const sourceAccount = computed(
    () => accounts.value.find((a) => a.id === options.source().accountId) ?? null,
  );

  const coinUsdPrice = computed(() => (coin.value ? usdPriceOf(coin.value.code) : null));

  const placeTarget = computed(() =>
    place.value ? resolvePlaceTarget(place.value, accounts.value, otherName.value) : null,
  );

  const check = computed(() => {
    const { currency } = options.source();
    const target = placeTarget.value;
    return checkTransfer({
      sent: sent.value,
      sentCurrency: currency,
      sentUsdPrice: usdPriceOf(currency),
      received: received.value,
      coin: coin.value,
      coinUsdPrice: coinUsdPrice.value,
      sourceName: sourceAccount.value?.name ?? '',
      spendable: null,
      // Списание уже случилось в банке: остаток в приложении ещё не уменьшен, сверять не с чем.
      linked: true,
      sameAccount: target?.kind === 'existing' && target.account.id === sourceAccount.value?.id,
    });
  });

  const seam = computed(() => check.value.seam);
  const canSubmit = computed(
    () => check.value.canSubmit && !!placeTarget.value && !!sourceAccount.value,
  );
  const usdEstimate = computed(() => usdEstimateLine(received.value, coinUsdPrice.value));
  const note = computed(() => placeNote(placeTarget.value));

  /** Новое уведомление — чистый билет и чистый журнал повтора. */
  function reset(next: { sent: number }) {
    recorder.reset();
    sent.value = next.sent;
    received.value = 0;
    otherName.value = '';
    pickedPlace.value = null;
    pickedCoin.value = null;
  }

  async function submit(
    item: ImportedTransaction,
    meta: { userId: string; description: string },
  ): Promise<CryptoRecordResult> {
    const { accountId, currency } = options.source();
    if (!accountId || !place.value || !coin.value) {
      return { status: 'failed', error: new Error('Crypto purchase is incomplete') };
    }
    const amount = sent.value;
    const quantity = received.value;
    const coinCode = coin.value.code;
    return recorder.submit({
      place: place.value,
      otherName: otherName.value,
      accounts: accounts.value,
      link: { importId: item.id, accountId },
      record: (toAccountId) =>
        transactionsApi.create(
          cryptoTransferPayload({
            userId: meta.userId,
            fromAccountId: accountId,
            amount,
            currency,
            toAccountId,
            toAmount: quantity,
            toCurrency: coinCode,
            date: importMoment(item),
            description: meta.description.trim() || null,
          }),
        ),
    });
  }

  return {
    sent,
    received,
    otherName,
    place,
    coin,
    suggestions: currencies,
    placeTarget,
    seam,
    canSubmit,
    usdEstimate,
    note,
    /** Перевод записан, уведомление нет: билет заморожен до подтверждения. */
    isRecorded: recorder.isRecorded,
    reset,
    submit,
  };
}
