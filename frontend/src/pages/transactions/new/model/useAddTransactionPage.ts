import { computed, ref, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  provideFormRecordKey,
  useTransactionForm,
  useSubmitTransaction,
  type DebtPrefill,
} from '@/features/add-transaction';
import { useAccounts } from '@/entities/account';
import { useCategories } from '@/entities/category';
import { useProfile } from '@/shared/api';
import { useSplitExpense, useSplitRecorder } from '@/features/split-expense';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';

interface AddTransactionPageOptions {
  /**
   * Куда уходить после успешного сохранения. Мобильная страница возвращается
   * назад с анимацией слайда, десктопная модалка просто закрывается — это
   * единственное, чем платформы здесь расходятся.
   */
  onDone: () => void;
}

/**
 * Вся начинка экрана «Новая операция», общая для мобильной страницы и
 * десктопной модалки: запросы, предзаполнение из query, автовыбор счёта,
 * разделение расхода и отправка.
 *
 * Держать это в самих SFC нельзя: разметка у платформ разная, а логика — одна,
 * и продублированная она разъезжается при первой же правке.
 */
export function useAddTransactionPage({ onDone }: AddTransactionPageOptions) {
  const route = useRoute();
  const { userId } = useCurrentUser();

  const { accounts, isLoading: accountsLoading } = useAccounts(userId);
  const { expenseCategories, incomeCategories } = useCategories(userId);
  const { defaultAccountId } = useProfile(userId);
  const { currency: userCurrency } = useUserCurrency();

  const { formData, isValid, setType, updateField } = useTransactionForm();
  const { submit, submitAndWait } = useSubmitTransaction();
  const { recordSplit } = useSplitRecorder();

  const isSubmitting = ref(false);
  /** Не пуст — прошлая попытка могла дойти, и форма, чем бы она ни стала, повторяет именно её. */
  const recordKey = provideFormRecordKey();

  // Локальная ошибка валидации — отдельно от ошибки мутации, та уходит в тост.
  const validationError = ref<string | null>(null);

  // «Дать ещё» из «Записки» приходит с человеком и направлением в адресе.
  const debtType = route.query.debtType;
  const debtPrefill: DebtPrefill = {
    person_name: typeof route.query.person === 'string' ? route.query.person : undefined,
    debt_type: debtType === 'given' || debtType === 'taken' ? debtType : undefined,
  };

  const {
    splitData,
    shares,
    validationError: splitError,
    addParticipant,
    removeParticipant,
    updateParticipantAmount,
    setMethod: setSplitMethod,
    setMyShare,
    setIsIncluded,
    setEnabled: setSplitEnabled,
    reset: resetSplit,
  } = useSplitExpense(
    () => formData.value.amount,
    () => formData.value.currency,
  );

  // Участники переживают смену типа, но делится только расход.
  const splitValidationError = computed(() =>
    formData.value.type === 'expense' ? splitError.value : null,
  );

  const isSplit = computed(() => formData.value.type === 'expense' && shares.value.length > 0);

  onMounted(() => {
    const typeParam = route.query.type as string;
    if (
      typeParam === 'income' ||
      typeParam === 'expense' ||
      typeParam === 'transfer' ||
      typeParam === 'debt'
    ) {
      setType(typeParam);
    }

    // Предзаполнение категории из быстрого действия.
    const categoryId = route.query.categoryId as string;
    if (categoryId) {
      updateField('categoryId', categoryId);
    }

    // Сумма и дата приходят из расхождения с банком.
    const amount = Number(route.query.amount);
    if (Number.isFinite(amount) && amount > 0) updateField('amount', amount);
    const date = Date.parse(String(route.query.date));
    if (!Number.isNaN(date)) updateField('date', date);
  });

  // Счёт подставляется, как только счета загрузились: query > счёт по умолчанию > первый.
  watch(
    [accounts, defaultAccountId],
    ([accs, defaultId]) => {
      if (accs.length > 0 && !formData.value.accountId) {
        const queryAccountId = route.query.accountId as string;
        const queryAccount = queryAccountId ? accs.find((a) => a.id === queryAccountId) : null;

        const selectedId = queryAccount
          ? queryAccountId
          : defaultId && accs.some((a) => a.id === defaultId)
            ? defaultId
            : accs[0].id;

        const selectedAccount = accs.find((a) => a.id === selectedId);
        if (selectedAccount && selectedAccount.balances.length > 0) {
          updateField('accountId', selectedId);
          const { balances } = selectedAccount;
          const wanted = balances.find((b) => b.currency === route.query.currency) ?? balances[0];
          updateField('currency', wanted.currency);
        }
      }
    },
    { immediate: true },
  );

  /** Экран ждёт ответа: при сбое введённое и участники остаются, повтор — той же кнопкой. */
  async function recordAndWait(uid: string): Promise<boolean> {
    if (!formData.value.accountId) {
      validationError.value = 'Выберите счёт для транзакции';
      return false;
    }
    isSubmitting.value = true;
    try {
      const options = { key: recordKey };
      if (isSplit.value) await recordSplit(uid, formData.value, shares.value, options);
      else await submitAndWait(uid, formData.value, options);
      return true;
    } catch {
      // О причине уже сказал тост.
      return false;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function handleSubmit() {
    // Защита от второго нажатия до того, как первое отработало: иначе создаются
    // две одинаковые операции.
    if (isSubmitting.value) return;

    validationError.value = null;

    if (formData.value.type === 'debt') {
      // Панель долга владеет своей отправкой и сама поднимает `debt-submitted`.
      return;
    }

    if (!userId.value) {
      validationError.value = 'Пользователь не авторизован';
      return;
    }

    if (splitValidationError.value) {
      validationError.value = splitValidationError.value;
      return;
    }

    if (isSplit.value || recordKey.value !== null) {
      if (!(await recordAndWait(userId.value))) return;
    } else {
      submit(userId.value, formData.value);
    }

    resetSplit();
    onDone();
  }

  return {
    debtPrefill,
    accounts,
    accountsLoading,
    expenseCategories,
    incomeCategories,
    defaultAccountId,
    userCurrency,
    formData,
    isValid,
    isSubmitting,
    validationError,
    splitData,
    splitValidationError,
    addParticipant,
    removeParticipant,
    updateParticipantAmount,
    setSplitMethod,
    setMyShare,
    setIsIncluded,
    setSplitEnabled,
    handleSubmit,
  };
}
