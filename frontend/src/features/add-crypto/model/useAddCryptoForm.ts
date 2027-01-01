import { computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useAccounts } from '@/entities/account/api/useAccounts';
import type { AccountWithBalances } from '@/entities/account';
import { useRecordEntry } from '@/entities/debt';
import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import { spendableBalance } from '@/entities/transaction/lib/operationBalance';
import { useImportedTransactions } from '@/entities/imported-transaction/api/useImportedTransactions';
import { importRecordKey } from '@/entities/imported-transaction/model/importRecordKey';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import { getTodayISO, operationDay, operationMoment } from '@/shared/lib/date';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';
import type { RecordKey } from '@/shared/api/recordOnce';
import { useToast } from '@/shared/lib/composables/useToast';
import {
  checkOpening,
  checkTransfer,
  defaultSourceCurrency,
  findLinkCandidates,
  importMoment,
  usdEstimateLine,
} from './addCryptoRules';
import {
  defaultExistingPlace,
  defaultPlaceChoice,
  resolvePlaceTarget,
  type PlaceChoice,
} from './places';
import { cryptoTransferPayload } from './cryptoTransfer';
import { cryptoRecordToast, useCryptoRecordSubmit } from './useCryptoRecordSubmit';
import { useUsdPrices } from './useUsdPrices';

export type AddCryptoMode = 'transfer' | 'opening';

/** С чем открыли шторку. */
export interface AddCryptoPreset {
  /** Место выбрано заранее: тап по бирже в пустом портфеле. */
  place?: PlaceChoice | null;
  /** «У меня уже есть счёт для криптовалюты» — место по умолчанию из существующих счетов. */
  existingAccount?: boolean;
}

const RECORD_TEXTS = {
  done: 'Криптовалюта добавлена',
  recorded: 'Перевод записан',
  retry: 'Добавить',
  failed: 'Не удалось добавить криптовалюту',
};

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
 * «Добавить криптовалюту»: перевод на счёт места или начальная позиция («Уже было»). Связанное
 * уведомление даёт сумму и дату и закрывается вместе с переводом.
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
  const { recordEntry, recordOperation } = useRecordEntry();
  const { accounts, isLoading: accountsLoading } = useAccounts(userId);
  const { items: importItems, confirmImported } = useImportedTransactions(userId);
  const { currencies, usdPriceOf } = useUsdPrices({ userId, baseCurrency: options.baseCurrency });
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
  const formKey: RecordKey = ref(null);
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
    linkedImport.value ? operationDay(importMoment(linkedImport.value)) : null,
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
    formKey.value = null;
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

  /** Начатое формой идёт за ней и после связки, начатое инбоксом — за уведомлением. */
  function recordKey(linked: ImportedTransaction | null): RecordKey {
    if (!linked) return formKey;
    const importKey = importRecordKey(linked.id);
    const shared = computed({
      get: () => formKey.value ?? importKey.value,
      set: (attempt) => {
        formKey.value = importKey.value = attempt;
      },
    });
    return Object.assign(shared, { isKeptAfterRecord: true });
  }

  function recordRequest() {
    const transfer = mode.value === 'transfer';
    const linked = transfer ? linkedImport.value : null;
    const coinCode = coin.value!.code;
    const quantity = received.value;
    const when = linked ? importMoment(linked) : operationMoment(date.value);
    const uid = toValue(userId)!;

    if (!transfer) {
      const paid = paidUsd.value;
      return {
        link: null,
        record: (accountId: string) =>
          recordEntry(
            formKey,
            {
              transaction: {
                type: 'adjustment',
                account_id: accountId,
                category_id: CATEGORY_IDS.BALANCE_ADJUSTMENT,
                amount: quantity,
                currency: coinCode,
                date: when,
              },
              debts: [],
              // Без цены сервер посчитает её по курсу, и по ответу не понять, чья она.
              unseen: { name: 'Цена покупки', value: String(paid) },
            },
            async (id) => ({
              transaction: await transactionsApi.createOpeningPosition({
                id,
                accountId,
                currency: coinCode,
                amount: quantity,
                usdValue: paid > 0 ? paid : undefined,
                date: when,
              }),
              debts: [],
            }),
          ),
      };
    }

    const fromAccountId = sourceAccountId.value!;
    const fromCurrency = sentCurrency.value;
    const amount = sent.value;
    return {
      link: linked ? { importId: linked.id, accountId: fromAccountId } : null,
      record: (toAccountId: string) =>
        recordOperation(
          recordKey(linked),
          cryptoTransferPayload({
            userId: uid,
            fromAccountId,
            amount,
            currency: fromCurrency,
            toAccountId,
            toAmount: quantity,
            toCurrency: coinCode,
            date: when,
          }),
        ),
    };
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
      if (result.status === 'failed') console.error('Failed to add crypto:', result.error);
      if (result.status === 'done') formKey.value = null;
      const linked = mode.value === 'transfer' && !!linkedImport.value;
      if (result.status !== 'done' || result.isAsWanted) {
        toast(cryptoRecordToast(result, RECORD_TEXTS, linked));
      }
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
    /** Перевод записан, уведомление нет: править нечего, повтор только закрывает его. */
    locked: recorder.isRecorded,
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
