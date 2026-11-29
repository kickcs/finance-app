import { computed, watch } from 'vue';
import { DEFAULT_CURRENCY } from '@/entities/currency';
import { getCurrencySymbol, isFiatCurrencyCode } from '@/shared/lib/format/currency';
import type { AccountWithBalances } from '@/entities/account';
import type { TransactionFormData } from './useTransactionForm';

interface PanelProps {
  formData: TransactionFormData;
  accounts: AccountWithBalances[];
}

interface PanelEmit {
  (e: 'update:formData', value: TransactionFormData): void;
}

export function usePanelState(props: PanelProps, emit: PanelEmit) {
  const selectedAccount = computed(() =>
    props.accounts.find((a) => a.id === props.formData.accountId),
  );

  // Долг в криптовалюте бэкенд не примет — такие балансы в выбор валюты долга не попадают.
  function currenciesOf(account: AccountWithBalances | undefined): string[] {
    const currencies = account?.balances.map((b) => b.currency) ?? [];
    return props.formData.type === 'debt' ? currencies.filter(isFiatCurrencyCode) : currencies;
  }

  const availableCurrencies = computed(() => currenciesOf(selectedAccount.value));

  const isMultiCurrency = computed(() => availableCurrencies.value.length > 1);

  const currencySymbol = computed(() => getCurrencySymbol(props.formData.currency));

  const currentBalance = computed(() => {
    if (!selectedAccount.value) return 0;
    return (
      selectedAccount.value.balances.find((b) => b.currency === props.formData.currency)?.balance ??
      0
    );
  });

  /**
   * Хватает ли на счёте денег под операцию. Доход счёт не списывает — сравнивать
   * его сумму с остатком нечего: иначе на подтверждении импорта зарплата,
   * которая больше текущего остатка, выдавала «Не хватает …» ровно на разницу.
   * Долг тут считается списанием по умолчанию: направление зависит от формы, и
   * там, где оно известно (`TransactionForm`), предупреждение считают своё.
   */
  const hasSufficientFunds = computed(
    () => props.formData.type === 'income' || props.formData.amount <= currentBalance.value,
  );

  function updateField<K extends keyof TransactionFormData>(
    field: K,
    value: TransactionFormData[K],
  ) {
    emit('update:formData', { ...props.formData, [field]: value });
  }

  function handleAccountChange(accountId: string) {
    const account = props.accounts.find((a) => a.id === accountId);
    const firstCurrency = currenciesOf(account)[0] || DEFAULT_CURRENCY;
    emit('update:formData', {
      ...props.formData,
      accountId,
      currency: firstCurrency,
    });
  }

  // Auto-correct currency if selected account (or the debt type) doesn't allow it
  watch(
    [selectedAccount, () => props.formData.type],
    ([account]) => {
      if (!account || account.balances.length === 0) return;
      if (availableCurrencies.value.includes(props.formData.currency)) return;
      const next = availableCurrencies.value[0] ?? DEFAULT_CURRENCY;
      if (next !== props.formData.currency) updateField('currency', next);
    },
    { immediate: true },
  );

  return {
    selectedAccount,
    availableCurrencies,
    isMultiCurrency,
    currencySymbol,
    currentBalance,
    hasSufficientFunds,
    updateField,
    handleAccountChange,
  };
}
