import { computed, reactive, ref, shallowReactive, shallowRef, watch } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import {
  useTransactionForm,
  type TransactionFormData,
} from '@/features/add-transaction/model/useTransactionForm';
import { useSplitExpense } from '@/features/split-expense/model/useSplitExpense';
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
  commissionCreated?: boolean;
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
  /** Вопрос на момент начала записи: пока она идёт, строка не должна сменить группу. */
  const heldQuestion = ref<QuestionKind | null>(null);
  const isOnFullScreen = ref(false);

  const baseType = source.type === 'income' ? 'income' : 'expense';
  setType(baseType);
  updateField('amount', Math.abs(source.amount ?? 0));
  updateField('currency', source.currency);
  updateField('date', source.occurred_at ? new Date(source.occurred_at).getTime() : Date.now());
  updateField('description', source.merchant ?? '');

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
    formData.value = next;
  }

  function dropSecondPart() {
    if (!formData.value.secondPart) return;
    updateField('secondPart', null);
    if (secondPartAnchor.value === 'primary') updateField('amount', bankAmount.value);
  }

  /** Правка итога при двух счетах двигает вторую часть: первая закреплена банком. */
  function setAmount(value: number) {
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
    setType(next);
  }

  /** Перевод и покупку криптовалюты заполняют только на полном экране. */
  const needsFullScreen = computed(() => isCrypto.value || type.value === 'transfer');
  /** Форма до перехода к ним: незаконченные счета и валюта не должны утечь в расход. */
  let plainForm: TransactionFormData | null = null;

  function pickType(next: ReviewType) {
    if ((next === 'crypto') !== isCrypto.value) error.value = null;
    if (!needsFullScreen.value) plainForm = { ...formData.value };
    isCrypto.value = next === 'crypto';
    if (next !== 'crypto') applyType(next);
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

  /** Банк мог прислать отмену и уменьшить сумму; правку человека не перетираем. */
  function followServerAmount(next: ImportedTransaction) {
    const before = bankAmount.value;
    const after = Math.abs(next.amount ?? 0);
    if (after === before) return;
    const follow = (form: TransactionFormData): TransactionFormData => {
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
    prefillCategory(references);
  }

  /** В инбокс уходит только то, что в нём видно и можно поправить. */
  function dropUnfinished() {
    if (needsFullScreen.value && plainForm) {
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
    heldQuestion,
    isOnFullScreen,

    type,
    reviewType,
    isCrypto,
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
    applyDebtAssign,
    resetDebtAssign,
    pickType,
    sync,
    enterFullScreen,
    leaveFullScreen,
  });
}

export type ImportDraft = ReturnType<typeof createImportDraft>;
