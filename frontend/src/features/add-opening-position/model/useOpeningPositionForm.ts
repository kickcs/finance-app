import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import { transactionsApi } from '@/entities/transaction/api/transactionsApi';
import type { AccountWithBalances } from '@/entities/account';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import { invalidateAccountRelated, invalidateTransactionRelated } from '@/shared/api/invalidation';
import { calendarDateToIso, getTodayISO } from '@/shared/lib/date';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';
import { useToast } from '@/shared/ui/primitives/toast';

type AmountInput = number | '';

/** Счёт, где крипта уже есть, вероятнее всего нужный; иначе — первый. */
function defaultAccountId(accounts: AccountWithBalances[]): string | null {
  const withCrypto = accounts.find((a) => a.balances.some((b) => !isFiatCurrencyCode(b.currency)));
  return (withCrypto ?? accounts[0])?.id ?? null;
}

/** Сегодня — текущий момент, а не полдень: иначе операция встала бы в будущее. */
function toTransactionDate(date: string): string {
  return date === getTodayISO() ? new Date().toISOString() : calendarDateToIso(date);
}

export function useOpeningPositionForm(
  userId: MaybeRefOrGetter<string | null>,
  accounts: MaybeRefOrGetter<AccountWithBalances[]>,
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const accountId = ref<string | null>(null);
  const coin = ref<CryptoCatalogCoin | null>(null);
  const amount = ref<AmountInput>('');
  const usdValue = ref<AmountInput>('');
  const date = ref(getTodayISO());
  const isSubmitting = ref(false);

  watch(
    () => toValue(accounts),
    (list) => {
      if (!list.some((a) => a.id === accountId.value)) accountId.value = defaultAccountId(list);
    },
    { immediate: true },
  );

  const quantity = computed(() => (typeof amount.value === 'number' ? amount.value : 0));
  const paidUsd = computed(() => (typeof usdValue.value === 'number' ? usdValue.value : null));

  const isValid = computed(() => !!accountId.value && !!coin.value && quantity.value > 0);

  const averagePrice = computed(() =>
    quantity.value > 0 && paidUsd.value ? paidUsd.value / quantity.value : null,
  );

  function reset() {
    accountId.value = defaultAccountId(toValue(accounts));
    coin.value = null;
    amount.value = '';
    usdValue.value = '';
    date.value = getTodayISO();
  }

  async function submit(): Promise<boolean> {
    const uid = toValue(userId);
    if (!isValid.value || !uid || isSubmitting.value) return false;
    isSubmitting.value = true;
    try {
      await transactionsApi.createOpeningPosition({
        accountId: accountId.value!,
        currency: coin.value!.code,
        amount: quantity.value,
        usdValue: paidUsd.value ?? undefined,
        date: toTransactionDate(date.value),
      });
      await Promise.all([
        invalidateTransactionRelated(queryClient, uid),
        invalidateAccountRelated(queryClient, uid),
      ]);
      toast({ title: 'Позиция добавлена', variant: 'success' });
      return true;
    } catch (e) {
      console.error('Failed to create opening position:', e);
      toast({
        title: 'Ошибка',
        description: 'Не удалось добавить начальную позицию',
        variant: 'error',
      });
      return false;
    } finally {
      isSubmitting.value = false;
    }
  }

  return {
    accountId,
    coin,
    amount,
    usdValue,
    date,
    isValid,
    isSubmitting,
    averagePrice,
    submit,
    reset,
  };
}
