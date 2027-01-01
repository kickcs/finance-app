import { computed, reactive, ref, shallowReactive, shallowRef, watch } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import {
  useTransactionForm,
  type TransactionFormData,
} from '@/features/add-transaction/model/useTransactionForm';
import { useSplitExpense } from '@/features/split-expense/model/useSplitExpense';
import { detectCashFee, findCashAccount, withCashTotal } from './cashWithdrawal';
import { decideCategoryPrefill } from './categoryPrefill';
import { emptyCryptoTicket } from './cryptoPurchase';
import {
  debtDirectionForType,
  emptyDebtAssign,
  validateDebtAssign,
  type DebtAssignState,
} from './debtAssign';
import { reviewRows, type OperationType, type ReviewType } from './reviewRows';
import type { QuestionKind } from './triage';

/** Что уже записано по импорту: повтор продолжает с этого места и не создаёт дублей. */
export interface ImportRecord {
  kind: 'transaction' | 'repayment' | 'crypto';
  transactionId: string;
  accountId: string;
  toAccountId?: string;
  /** Вторая часть оплаты с двух счетов — откат убирает её вместе с первой. */
  siblingId?: string | null;
  /** `partial` — долги могли создаться не все: повтор сначала отменит операцию вместе с ними. */
  splitDebts?: 'created' | 'partial';
}

export interface DraftReferences {
  accounts: readonly AccountWithBalances[];
  expenseCategories: readonly Category[];
  incomeCategories: readonly Category[];
}

export function accountHoldsCurrency(
  account: AccountWithBalances | null | undefined,
  currency: string,
): boolean {
  return !!account?.balances.some((balance) => balance.currency === currency);
}

/**
 * Черновик записи по одному импорту: поля формы, разделение, долг, ответы на вопросы и журнал
 * записанного. Общий для строки инбокса и полного экрана. Вызывать внутри effectScope.
 */
export function createImportDraft(source: ImportedTransaction) {
  const item = shallowRef(source);
  const { formData, isValid, secondPartError, setType, updateField } = useTransactionForm();
  const split = useSplitExpense(() => formData.value.amount);
  const debtAssign = ref<DebtAssignState>(emptyDebtAssign());
  const isCrypto = ref(false);
  const cryptoTicket = shallowReactive(emptyCryptoTicket());
  const answers = reactive({ notRepayment: false, plainExpense: false, onlyMe: false });

  const status = ref<'idle' | 'saving' | 'done'>('idle');
  const error = ref<string | null>(null);
  const record = ref<ImportRecord | null>(null);
  /** Ключ повтора: им черновик узнаёт запись, ответ на которую потерялся. */
  const recordKey = ref<string | null>(null);
  /** Вопрос на момент начала записи: пока она идёт, строка не должна сменить группу. */
  const heldQuestion = ref<QuestionKind | null>(null);
  const isOnFullScreen = ref(false);

  const baseType = source.type === 'income' ? 'income' : 'expense';
  setType(baseType);
  updateField('amount', Math.abs(source.amount ?? 0));
  updateField('currency', source.currency);
  updateField('date', source.occurred_at ? new Date(source.occurred_at).getTime() : Date.now());
  updateField('description', source.merchant ?? '');

  /** Списано при снятии наличных: на руки плюс комиссия. */
  const cashTotal = ref(formData.value.amount);
  if (source.is_cash_withdrawal) {
    setType('transfer');
    formData.value = withCashTotal(formData.value, cashTotal.value);
  }

  /** Банк прислал операцию без суммы — её вводит человек. */
  const needsManualAmount = computed(() => item.value.amount === null);
  /** Сумма из уведомления — первая часть оплаты; вторая добавляется к ней сверху. */
  const bankAmount = computed(() => Math.abs(item.value.amount ?? 0));
  const secondPartAnchor = computed(() => (needsManualAmount.value ? 'total' : 'primary'));
  /** Пока сумму не ввели, валюту операции ещё может задать счёт. */
  const currencyFollowsAccount = computed(
    () => needsManualAmount.value && formData.value.amount <= 0,
  );

  const type = computed<OperationType>(() =>
    formData.value.type === 'income' || formData.value.type === 'transfer'
      ? formData.value.type
      : 'expense',
  );
  const reviewType = computed<ReviewType>(() => (isCrypto.value ? 'crypto' : type.value));

  /** Снятие наличных: перевод, который целиком виден и заполняется в инбоксе. */
  const isCashTransfer = computed(
    () => item.value.is_cash_withdrawal && type.value === 'transfer' && !isCrypto.value,
  );

  const debtDirection = computed(() => debtDirectionForType(type.value));
  const hasDebtAssign = computed(() => debtAssign.value.personName.trim().length > 0);
  // Комиссия бывает только при выдаче: после смены типа на доход она не должна утечь в долг.
  const debtFee = computed(() =>
    hasDebtAssign.value && debtDirection.value === 'given' ? debtAssign.value.fee : 0,
  );
  const rows = computed(() => reviewRows(reviewType.value, hasDebtAssign.value));
  const hasSplit = computed(
    () => split.splitData.value.enabled && split.splitData.value.participants.length > 0,
  );
  /** На сколько человек разделено, считая самого пользователя. */
  const splitCount = computed(() => {
    const { participants, isIncluded } = split.splitData.value;
    return participants.length + (isIncluded ? 1 : 0);
  });

  const isRecorded = computed(() => record.value !== null);
  /** Правки уже ни на что не повлияют: запись идёт или прошла. */
  const isLocked = computed(() => isRecorded.value || status.value !== 'idle');
  const canRecord = computed(() =>
    hasDebtAssign.value ? !!formData.value.accountId && formData.value.amount > 0 : isValid.value,
  );

  function validate(): string | null {
    if (!formData.value.accountId) return 'Выберите счёт для транзакции';
    if (hasDebtAssign.value && debtDirection.value) {
      return validateDebtAssign(
        { ...debtAssign.value, fee: debtFee.value },
        formData.value.amount,
        debtDirection.value,
      );
    }
    if (hasSplit.value && !split.isValid.value) {
      return split.validationError.value || 'Проверьте данные разделения расхода';
    }
    return canRecord.value ? null : (secondPartError.value ?? 'Заполните сумму и категорию');
  }

  /** Ответ, который закрывает вопрос и ничего не меняет в самой операции. */
  function answer(key: keyof typeof answers) {
    answers[key] = true;
  }

  /** Панели общей формы отдают её целиком. */
  function replaceForm(next: TransactionFormData) {
    const { feeAmount, feeType } = formData.value;
    const isFeeChanged = next.feeAmount !== feeAmount || next.feeType !== feeType;
    formData.value =
      isCashTransfer.value && isFeeChanged ? withCashTotal(next, cashTotal.value, next) : next;
  }

  function dropSecondPart() {
    if (!formData.value.secondPart) return;
    updateField('secondPart', null);
    if (secondPartAnchor.value === 'primary') updateField('amount', bankAmount.value);
  }

  /** Правка итога при двух счетах двигает вторую часть: первая закреплена банком. */
  function setAmount(value: number) {
    if (isCashTransfer.value) {
      cashTotal.value = value;
      formData.value = withCashTotal(formData.value, value);
      return;
    }
    const part = formData.value.secondPart;
    if (part && secondPartAnchor.value === 'primary') {
      const second = Math.max(0, Math.round((value - bankAmount.value) * 100) / 100);
      updateField('secondPart', { ...part, amount: second });
    }
    updateField('amount', value);
  }

  /** Валюта операции остаётся, если на новом счёте она есть. */
  function selectAccount(account: AccountWithBalances) {
    const { currency } = formData.value;
    const fallback = account.balances[0]?.currency ?? currency;
    formData.value = {
      ...formData.value,
      accountId: account.id,
      currency: accountHoldsCurrency(account, currency) ? currency : fallback,
    };
  }

  function selectCashAccount(account: AccountWithBalances) {
    const { currency, amount } = formData.value;
    formData.value = {
      ...formData.value,
      toAccountId: account.id,
      toCurrency: currency,
      toAmount: amount,
    };
  }

  function applyDebtAssign(next: DebtAssignState) {
    debtAssign.value = next;
    // Сумма целиком уходит в долг — делить нечего.
    if (split.splitData.value.enabled) split.setEnabled(false);
  }

  function resetDebtAssign() {
    debtAssign.value = emptyDebtAssign();
  }

  function applyType(next: OperationType) {
    if (next === formData.value.type) return;
    if (next === 'transfer') {
      dropSecondPart();
      resetDebtAssign();
    }
    if (formData.value.type === 'expense' && split.splitData.value.enabled) split.setEnabled(false);
    const isCashWithdrawal = item.value.is_cash_withdrawal;
    // Расходом или доходом списание записывается целиком, вместе с комиссией.
    if (isCashWithdrawal && type.value === 'transfer') updateField('amount', cashTotal.value);
    setType(next);
    if (isCashWithdrawal && next === 'transfer') {
      setAmount(formData.value.amount);
      if (latestReferences) prefillCashAccount(latestReferences);
    }
  }

  /** Перевод и покупку криптовалюты заполняют только на полном экране. */
  const needsFullScreen = computed(() => isCrypto.value || type.value === 'transfer');
  /** Форма до перехода к ним: незаконченные счета и валюта не должны утечь в расход. */
  let plainForm: TransactionFormData | null = null;

  function pickType(next: ReviewType) {
    if ((next === 'crypto') !== isCrypto.value) error.value = null;
    if (!needsFullScreen.value) plainForm = { ...formData.value };
    isCrypto.value = next === 'crypto';
    if (next === 'crypto') return;
    const wasTransfer = type.value === 'transfer';
    applyType(next);
    if (isCashTransfer.value && !wasTransfer) plainForm = { ...formData.value };
  }

  // Подсказка категории применяется один раз: дальше решает человек.
  let decidedCategory: string | null = null;

  function prefillCategory(references: DraftReferences) {
    const suggested = item.value.suggested_category_id;
    if (!suggested || suggested === decidedCategory || type.value === 'transfer') return;
    const decision = decideCategoryPrefill({
      suggestedCategoryId: suggested,
      currentCategoryId: formData.value.categoryId,
      pool: [
        ...(type.value === 'income' ? references.incomeCategories : references.expenseCategories),
      ],
    });
    if (decision === 'wait') return;
    decidedCategory = suggested;
    if (decision === 'apply') updateField('categoryId', suggested);
  }

  function prefillAccount(references: DraftReferences) {
    if (formData.value.accountId) return;
    const account = references.accounts.find((a) => a.id === item.value.suggested_account_id);
    if (!account) return;
    // Без нужной валюты на счёте операция записалась бы в чужой валюте — пусть счёт выберут руками.
    if (currencyFollowsAccount.value || accountHoldsCurrency(account, formData.value.currency)) {
      selectAccount(account);
    }
  }

  function prefillCashAccount(references: DraftReferences) {
    const { type: formType, toAccountId, currency, accountId } = formData.value;
    if (!item.value.is_cash_withdrawal || formType !== 'transfer' || toAccountId) return;
    const account = findCashAccount(
      references.accounts.filter((a) => a.id !== accountId && accountHoldsCurrency(a, currency)),
      item.value.suggested_to_account_id,
    );
    if (account) selectCashAccount(account);
  }

  /** Банк мог прислать отмену и уменьшить сумму; правку человека не перетираем. */
  function followServerAmount(next: ImportedTransaction) {
    const before = bankAmount.value;
    const after = Math.abs(next.amount ?? 0);
    if (after === before) return;
    const isCashTotalKept = cashTotal.value === before;
    if (isCashTotalKept) cashTotal.value = after;
    const follow = (form: TransactionFormData): TransactionFormData => {
      if (item.value.is_cash_withdrawal && form.type === 'transfer') {
        if (!isCashTotalKept) return form;
        const isFeeEdited =
          form.feeType === 'percent' || form.feeAmount !== detectCashFee(before, form.currency);
        return withCashTotal(form, after, isFeeEdited ? form : undefined);
      }
      const second = form.secondPart?.amount ?? 0;
      return form.amount === before + second ? { ...form, amount: after + second } : form;
    };
    formData.value = follow(formData.value);
    if (plainForm) plainForm = follow(plainForm);
  }

  let latestReferences: DraftReferences | null = null;

  /** Принимает свежие данные сервера и подставляет подсказки, как только есть из чего. */
  function sync(next: ImportedTransaction, references: DraftReferences) {
    latestReferences = references;
    if (isLocked.value) return;
    followServerAmount(next);
    item.value = next;
    prefillAccount(references);
    prefillCashAccount(references);
    prefillCategory(references);
  }

  /** Снятие наличных в валюте банка строка инбокса показывает целиком. */
  function isCashTransferVisible(): boolean {
    const { amount, currency, toCurrency } = formData.value;
    return (
      isCashTransfer.value &&
      amount > 0 &&
      currency === item.value.currency &&
      (!toCurrency || toCurrency === currency)
    );
  }

  /** В инбокс уходит только то, что в нём видно и можно поправить. */
  function dropUnfinished() {
    if (needsFullScreen.value && plainForm && !isCashTransferVisible()) {
      const { date, description } = formData.value;
      formData.value = { ...plainForm, date, description };
      isCrypto.value = false;
    }
    const isForeign = !needsManualAmount.value && formData.value.currency !== item.value.currency;
    if (isForeign || secondPartError.value) dropSecondPart();
    if (isForeign) {
      const { currency } = item.value;
      formData.value = { ...formData.value, accountId: null, currency, amount: bankAmount.value };
    }
    if (latestReferences) sync(item.value, latestReferences);
  }

  function enterFullScreen() {
    if (isCashTransfer.value && !isLocked.value) plainForm = { ...formData.value };
    isOnFullScreen.value = true;
  }
  function leaveFullScreen() {
    isOnFullScreen.value = false;
  }
  // С экрана могли уйти посреди записи: тогда чистим, когда она сорвётся.
  watch(
    () => isOnFullScreen.value || isLocked.value,
    (isKept) => {
      if (!isKept) dropUnfinished();
    },
    { flush: 'sync' },
  );

  return reactive({
    item,
    formData,
    split,
    debtAssign,
    answers,
    cryptoTicket,
    status,
    error,
    record,
    recordKey,
    heldQuestion,
    isOnFullScreen,

    type,
    reviewType,
    isCrypto,
    isCashTransfer,
    cashTotal,
    needsManualAmount,
    bankAmount,
    secondPartAnchor,
    currencyFollowsAccount,
    debtDirection,
    debtFee,
    hasDebtAssign,
    rows,
    hasSplit,
    splitCount,
    isRecorded,
    isLocked,
    canRecord,

    validate,
    answer,
    replaceForm,
    updateField,
    setAmount,
    selectAccount,
    selectCashAccount,
    applyDebtAssign,
    resetDebtAssign,
    pickType,
    sync,
    enterFullScreen,
    leaveFullScreen,
  });
}

export type ImportDraft = ReturnType<typeof createImportDraft>;
