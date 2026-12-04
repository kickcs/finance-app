import { computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useAccounts } from '@/entities/account/api/useAccounts';
import type { AccountWithBalances } from '@/entities/account';
import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import { useImportedTransactions } from '@/entities/imported-transaction/api/useImportedTransactions';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { useCryptoCurrencies } from '@/entities/crypto/api/useCryptoCurrencies';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import { useExchangeRates } from '@/shared/api/composables/useExchangeRates';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';
import { calendarDateToIso, getTodayISO, toLocalISODate } from '@/shared/lib/date';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { useToast } from '@/shared/lib/composables/useToast';
import {
  checkOpening,
  checkTransfer,
  defaultSourceCurrency,
  fiatUsdPrice,
  findLinkCandidates,
  importMoment,
  spendableBalance,
  usdEstimateLine,
} from './addCryptoRules';
import {
  defaultExistingPlace,
  defaultPlaceChoice,
  resolvePlaceTarget,
  type PlaceChoice,
} from './places';
import { useCryptoRecordSubmit, type CryptoRecordResult } from './useCryptoRecordSubmit';

export type AddCryptoMode = 'transfer' | 'opening';

/** С чем открыли шторку. */
export interface AddCryptoPreset {
  /** Место выбрано заранее: тап по бирже в пустом портфеле. */
  place?: PlaceChoice | null;
  /** «У меня уже есть счёт для крипты» — место по умолчанию из существующих счетов. */
  existingAccount?: boolean;
}

/** Сегодня — текущий момент, а не полдень: иначе операция встала бы в будущее. */
function toTransactionDate(date: string): string {
  return date === getTodayISO() ? new Date().toISOString() : calendarDateToIso(date);
}

function defaultSourceAccount(
  accounts: readonly AccountWithBalances[],
  preferredId: string | null | undefined,
): AccountWithBalances | null {
  return (
    accounts.find((a) => a.id === preferredId) ??
    accounts.find((a) => a.balances.some((b) => isFiatCurrencyCode(b.currency) && b.balance > 0)) ??
    accounts[0] ??
    null
  );
}

/**
 * Форма «Добавить крипту». Перевод со счёта — обычный `transfer` на счёт места с монетой в
 * `to_currency`; «Уже было» — начальная позиция. Списание из подтверждения импорта можно связать
 * с переводом: тогда сумма и дата берутся из уведомления, и оно закрывается вместе с ним.
 */
export function useAddCryptoForm(
  userId: MaybeRefOrGetter<string | null>,
  options: {
    /** Основная валюта пользователя: курсы фиата к USD считаются от неё. */
    baseCurrency: MaybeRefOrGetter<string>;
    defaultAccountId?: MaybeRefOrGetter<string | null | undefined>;
  },
) {
  const { toast } = useToast();
  const { accounts, isLoading: accountsLoading } = useAccounts(userId);
  const { items: importItems, confirmImported } = useImportedTransactions(userId);
  const { currencies, byCode } = useCryptoCurrencies(userId);
  const { rates } = useExchangeRates(options.baseCurrency);
  const recorder = useCryptoRecordSubmit({ userId, confirmImported });

  const mode = ref<AddCryptoMode>('transfer');
  const sourceAccountId = ref<string | null>(null);
  const sourceCurrency = ref<string | null>(null);
  const sent = ref(0);
  const paidUsd = ref(0);
  const place = ref<PlaceChoice | null>(null);
  const otherName = ref('');
  const coin = ref<CryptoCatalogCoin | null>(null);
  const received = ref(0);
  const date = ref(getTodayISO());
  // Сам объект, а не id: подтверждение убирает уведомление из кэша раньше ответа сервера, и при
  // сбое связка не должна потеряться.
  const linkedImport = shallowRef<ImportedTransaction | null>(null);
  const isSubmitting = ref(false);
  let preset: AddCryptoPreset = {};

  const sourceAccount = computed(
    () => accounts.value.find((a) => a.id === sourceAccountId.value) ?? null,
  );
  const sentCurrency = computed(() => sourceCurrency.value ?? toValue(options.baseCurrency));

  function selectSource(accountId: string, currency?: string) {
    const account = accounts.value.find((a) => a.id === accountId);
    if (!account) return;
    const nextCurrency =
      currency ?? defaultSourceCurrency(account, toValue(options.baseCurrency)) ?? null;
    // Уведомление принадлежит конкретному счёту и валюте — с другим источником связка ложная.
    if (account.id !== sourceAccountId.value || nextCurrency !== sourceCurrency.value) unlink();
    sourceAccountId.value = account.id;
    sourceCurrency.value = nextCurrency;
  }

  function initialPlace(list: readonly AccountWithBalances[]): PlaceChoice | null {
    if (preset.place) return preset.place;
    if (preset.existingAccount) return defaultExistingPlace(list, sourceAccountId.value);
    return defaultPlaceChoice(list);
  }

  // Счета могут прийти позже открытия шторки: источник и место по умолчанию — по их приходу.
  watch(
    [accounts, accountsLoading],
    ([list, loading]) => {
      if (!list.some((a) => a.id === sourceAccountId.value)) {
        const fallback = defaultSourceAccount(list, toValue(options.defaultAccountId));
        if (fallback) selectSource(fallback.id);
        else sourceAccountId.value = sourceCurrency.value = null;
      }
      if (place.value?.kind === 'account') {
        const { accountId } = place.value;
        if (!loading && !list.some((a) => a.id === accountId)) place.value = null;
      }
      if (!place.value && !loading) place.value = initialPlace(list);
    },
    { immediate: true },
  );

  function usdPriceOf(currency: string): number | null {
    if (!isFiatCurrencyCode(currency)) return byCode.value.get(currency)?.usd_rate ?? null;
    return fiatUsdPrice(currency, toValue(options.baseCurrency), rates.value);
  }

  const coinUsdPrice = computed(() => (coin.value ? usdPriceOf(coin.value.code) : null));

  const placeTarget = computed(() =>
    place.value ? resolvePlaceTarget(place.value, accounts.value, otherName.value) : null,
  );

  const linkCandidates = computed(() => {
    if (mode.value !== 'transfer' || linkedImport.value || !sourceAccountId.value) return [];
    return findLinkCandidates(importItems.value, {
      accountId: sourceAccountId.value,
      currency: sentCurrency.value,
      amount: sent.value,
      date: date.value,
    });
  });

  function link(item: ImportedTransaction) {
    linkedImport.value = item;
    sent.value = Math.abs(item.amount ?? 0);
  }

  function unlink() {
    linkedImport.value = null;
  }

  /** Связано — дата уведомления, со временем списания. */
  const linkedDate = computed(() =>
    linkedImport.value ? toLocalISODate(new Date(importMoment(linkedImport.value))) : null,
  );

  const check = computed(() => {
    if (mode.value === 'opening') {
      return checkOpening({
        paidUsd: paidUsd.value,
        received: received.value,
        coin: coin.value,
        coinUsdPrice: coinUsdPrice.value,
      });
    }
    const source = sourceAccount.value;
    const target = placeTarget.value;
    return checkTransfer({
      sent: sent.value,
      sentCurrency: sentCurrency.value,
      sentUsdPrice: usdPriceOf(sentCurrency.value),
      received: received.value,
      coin: coin.value,
      coinUsdPrice: coinUsdPrice.value,
      sourceName: source?.name ?? '',
      spendable: source ? spendableBalance(source, sentCurrency.value) : null,
      linked: !!linkedImport.value,
      sameAccount: target?.kind === 'existing' && target.account.id === source?.id,
    });
  });

  const seam = computed(() => check.value.seam);
  const needsPlaceName = computed(() => place.value?.kind === 'other' && !otherName.value.trim());

  const canSubmit = computed(
    () =>
      check.value.canSubmit &&
      !!placeTarget.value &&
      !needsPlaceName.value &&
      (mode.value === 'opening' || !!sourceAccount.value),
  );

  const usdEstimate = computed(() => usdEstimateLine(received.value, coinUsdPrice.value));

  function reset(next: AddCryptoPreset = {}) {
    preset = next;
    recorder.reset();
    mode.value = 'transfer';
    sent.value = 0;
    paidUsd.value = 0;
    otherName.value = '';
    coin.value = null;
    received.value = 0;
    date.value = getTodayISO();
    linkedImport.value = null;
    const source = defaultSourceAccount(accounts.value, toValue(options.defaultAccountId));
    if (source) selectSource(source.id);
    place.value = accountsLoading.value ? null : initialPlace(accounts.value);
  }

  function recordRequest() {
    const transfer = mode.value === 'transfer';
    const linked = transfer ? linkedImport.value : null;
    const coinCode = coin.value!.code;
    const quantity = received.value;
    const when = linked ? importMoment(linked) : toTransactionDate(date.value);
    const uid = toValue(userId)!;

    if (!transfer) {
      const paid = paidUsd.value;
      return {
        link: null,
        record: (accountId: string) =>
          transactionsApi.createOpeningPosition({
            accountId,
            currency: coinCode,
            amount: quantity,
            usdValue: paid > 0 ? paid : undefined,
            date: when,
          }),
      };
    }

    const fromAccountId = sourceAccountId.value!;
    const fromCurrency = sentCurrency.value;
    const amount = sent.value;
    return {
      link: linked ? { importId: linked.id, accountId: fromAccountId } : null,
      record: (toAccountId: string) =>
        transactionsApi.create({
          user_id: uid,
          account_id: fromAccountId,
          category_id: CATEGORY_IDS.TRANSFER,
          type: 'transfer',
          amount,
          currency: fromCurrency,
          description: null,
          date: when,
          to_account_id: toAccountId,
          to_amount: quantity,
          to_currency: coinCode,
        }),
    };
  }

  function notify(result: CryptoRecordResult) {
    if (result.status === 'done') {
      const parts = [
        result.place.created && `Счёт «${result.place.name}» создан`,
        mode.value === 'transfer' && linkedImport.value && 'уведомление закрыто',
      ].filter(Boolean);
      toast({
        title: 'Крипта добавлена',
        description: parts.length ? parts.join(', ') : undefined,
        variant: 'success',
      });
    } else if (result.status === 'unlinked') {
      toast({
        title: 'Перевод записан',
        description: 'Но уведомление не закрылось. Нажмите «Добавить» ещё раз',
        variant: 'warning',
      });
    } else {
      console.error('Failed to add crypto:', result.error);
      toast({ title: 'Ошибка', description: 'Не удалось добавить крипту', variant: 'error' });
    }
  }

  async function submit(): Promise<boolean> {
    if (!canSubmit.value || !toValue(userId) || isSubmitting.value) return false;
    isSubmitting.value = true;
    try {
      const result = await recorder.submit({
        place: place.value!,
        otherName: otherName.value,
        accounts: accounts.value,
        ...recordRequest(),
      });
      notify(result);
      return result.status === 'done';
    } finally {
      isSubmitting.value = false;
    }
  }

  return {
    // Состояние формы
    mode,
    sourceAccountId,
    sourceCurrency: sentCurrency,
    sent,
    paidUsd,
    place,
    otherName,
    coin,
    received,
    date,
    linkedImport,
    isSubmitting,
    // Производное
    accounts,
    currencies,
    sourceAccount,
    placeTarget,
    linkCandidates,
    linkedDate,
    seam,
    canSubmit,
    needsPlaceName,
    usdEstimate,
    coinUsdPrice,
    // Действия
    selectSource,
    link,
    unlink,
    reset,
    submit,
  };
}
