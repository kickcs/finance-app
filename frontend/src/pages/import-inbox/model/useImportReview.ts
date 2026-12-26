import { computed, inject, provide, ref, shallowRef, watch, type InjectionKey } from 'vue';
import { useRouter } from 'vue-router';
import { useQueryClient } from '@tanstack/vue-query';
import { useAccounts } from '@/entities/account';
import { useCategories, type Category } from '@/entities/category';
import { getFrequentCategories } from '@/entities/category/model/useFrequentCategories';
import { defaultExcessCategoryId, excessCategoriesFor, useDebts } from '@/entities/debt';
import { useImportedTransactions, type ImportedTransaction } from '@/entities/imported-transaction';
import { useRecentTransactions } from '@/entities/transaction/api/useRecentTransactions';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { useProfile } from '@/shared/api/composables/useProfile';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { isCafeCategory, resolveCafeThreshold } from './cafeSplit';
import {
  eligibleRepaymentGroupsForImport,
  findRepaymentMatch,
  type RepaymentGroup,
} from './debtRepayment';
import { accountHoldsCurrency, type DraftReferences, type ImportDraft } from './importDraft';
import { importDraftStore } from './importDraftStore';
import { pendingQuestions, type QuestionKind } from './triage';
import { useImportRecorder } from './useImportRecorder';
import { useInboxSortOrder } from './useInboxSortOrder';

export type SheetKind =
  | 'account'
  | 'category'
  | 'comment'
  | 'split'
  | 'debt'
  | 'dismiss'
  | 'threshold';

/** Какая шторка открыта и для какой операции. */
function useReviewSheets() {
  const openKind = ref<SheetKind | null>(null);
  // Остаётся и после закрытия: шторка ещё уезжает и показывает свои данные.
  const target = shallowRef<ImportDraft | null>(null);
  return {
    openKind,
    target,
    open(kind: SheetKind, draft: ImportDraft | null = null) {
      target.value = draft ?? target.value;
      openKind.value = kind;
    },
    close() {
      openKind.value = null;
    },
  };
}

/** Данные и действия разбора импортов: одни и те же для инбокса и полного экрана. */
export function useImportReview(options: {
  /** Открыть операцию на полном экране; там, где он уже открыт, ничего не делает. */
  openFull: (draft: ImportDraft) => void;
}) {
  const router = useRouter();
  const { userId } = useCurrentUser();
  const { currency: baseCurrency } = useUserCurrency();
  const inbox = useImportedTransactions(userId);
  const accountsQuery = useAccounts(userId);
  const categoriesQuery = useCategories(userId);
  const debtsQuery = useDebts(userId, { status: 'active' });
  const profileQuery = useProfile(userId);
  const { transactions: recentTransactions } = useRecentTransactions(userId, 50);
  const { sortOrder, toggle: toggleSortOrder, sortItems } = useInboxSortOrder();

  const { items } = inbox;
  const { accounts } = accountsQuery;
  const { categories, expenseCategories, incomeCategories } = categoriesQuery;
  const { debts } = debtsQuery;

  const store = importDraftStore(useQueryClient());

  const references = computed<DraftReferences>(() => ({
    accounts: accounts.value,
    expenseCategories: expenseCategories.value,
    incomeCategories: incomeCategories.value,
  }));

  watch(
    [items, references],
    ([list, refs]) => {
      // Пустой список до ответа сервера — ещё не повод выбросить черновики.
      if (!inbox.isLoading.value) store.sync(list, refs);
    },
    { immediate: true },
  );

  // --- Готовность данных ------------------------------------------------------
  // Пока чего-то не хватает, группу операции не определить: строки прыгали бы между группами.
  const isLoading = computed(
    () =>
      inbox.isLoading.value ||
      accountsQuery.isLoading.value ||
      categoriesQuery.isLoading.value ||
      debtsQuery.isLoading.value ||
      profileQuery.isLoading.value,
  );
  const failedQueries = computed(() =>
    [
      { query: inbox, empty: items.value.length === 0 },
      { query: accountsQuery, empty: accounts.value.length === 0 },
      { query: categoriesQuery, empty: categories.value.length === 0 },
      { query: debtsQuery, empty: debts.value.length === 0 },
    ].filter(({ query, empty }) => empty && !!query.error.value),
  );
  const loadFailed = computed(() => failedQueries.value.length > 0);
  function retryLoading() {
    failedQueries.value.forEach(({ query }) => query.refetch());
  }

  // --- Справочные ответы по черновику -----------------------------------------
  function categoriesFor(draft: ImportDraft): Category[] {
    return draft.type === 'income' ? incomeCategories.value : expenseCategories.value;
  }
  function categoryOf(draft: ImportDraft): Category | null {
    return categoriesFor(draft).find((c) => c.id === draft.formData.categoryId) ?? null;
  }
  function frequentCategoriesFor(draft: ImportDraft, limit: number): Category[] {
    return getFrequentCategories(categoriesFor(draft), recentTransactions.value, limit);
  }
  function accountOf(draft: ImportDraft) {
    return accounts.value.find((a) => a.id === draft.formData.accountId) ?? null;
  }
  /** Счета, на которых есть валюта операции: запись на другой счёт сменила бы ей валюту. */
  function accountsFor(draft: ImportDraft) {
    if (draft.needsManualAmount) return accounts.value;
    return accounts.value.filter((a) => accountHoldsCurrency(a, draft.formData.currency));
  }

  // --- Возврат долга ------------------------------------------------------------
  const repayments = computed(() => {
    const byImport = new Map<string, { groups: RepaymentGroup[]; match: RepaymentGroup | null }>();
    for (const { item } of store.drafts.values()) {
      const groups = eligibleRepaymentGroupsForImport(debts.value, item);
      byImport.set(item.id, { groups, match: findRepaymentMatch(groups, item) });
    }
    return byImport;
  });
  const repaymentGroupsFor = (draft: ImportDraft) =>
    repayments.value.get(draft.item.id)?.groups ?? [];
  const repaymentMatchOf = (draft: ImportDraft) =>
    repayments.value.get(draft.item.id)?.match ?? null;

  // --- Вопросы ------------------------------------------------------------------
  const cafeThreshold = computed(() =>
    resolveCafeThreshold(
      profileQuery.dashboardSettings.value?.cafe_split_threshold,
      baseCurrency.value,
    ),
  );

  function questionsOf(draft: ImportDraft): QuestionKind[] {
    const category = categoryOf(draft);
    const { formData, item, answers } = draft;
    return pendingQuestions(
      {
        recorded: draft.isRecorded,
        importType: item.type,
        merchant: item.merchant,
        suggestedCategoryId: item.suggested_category_id,
        type: draft.type,
        isCrypto: draft.isCrypto,
        amount: formData.amount,
        currency: formData.currency,
        categoryId: formData.categoryId,
        description: formData.description,
        hasDebtAssign: draft.hasDebtAssign,
        hasSplit: draft.hasSplit,
        hasSecondPart: !!formData.secondPart,
        ...answers,
      },
      {
        accountFits: accountHoldsCurrency(accountOf(draft), formData.currency),
        categoryExists: !!category,
        isCafe: !!category && isCafeCategory(category),
        matchesDebt: !!repaymentMatchOf(draft),
        cafeThreshold: cafeThreshold.value,
        baseCurrency: baseCurrency.value,
      },
    );
  }

  /** Вопрос, который сейчас стоит под операцией; во время записи — тот, с которого она началась. */
  function questionOf(draft: ImportDraft): QuestionKind | null {
    return draft.status === 'idle' ? (questionsOf(draft)[0] ?? null) : draft.heldQuestion;
  }

  // --- Список -------------------------------------------------------------------
  /** Из кэша операция уходит до ответа сервера — держим её строку, пока запись не закончится. */
  const ordered = computed<ImportDraft[]>(() => {
    const present = new Map<string, ImportedTransaction>();
    for (const item of items.value) if (store.drafts.has(item.id)) present.set(item.id, item);
    for (const draft of store.drafts.values()) {
      if (draft.status !== 'idle') present.set(draft.item.id, draft.item);
    }
    return sortItems([...present.values()]).map((item) => store.drafts.get(item.id)!);
  });
  const ready = computed(() => ordered.value.filter((draft) => questionOf(draft) === null));
  const asking = computed(() => ordered.value.filter((draft) => questionOf(draft) !== null));

  // --- Запись -------------------------------------------------------------------
  const recorder = useImportRecorder({
    userId,
    store,
    confirmImported: inbox.confirmImported,
    dismissImported: inbox.dismissImported,
    excessCategoryId(group) {
      const pool = excessCategoriesFor(group.debtType, {
        income: incomeCategories.value,
        expense: expenseCategories.value,
      });
      return defaultExcessCategoryId(group.debtType, pool);
    },
  });

  function holding<Args extends unknown[], Result>(
    action: (draft: ImportDraft, ...args: Args) => Result,
  ) {
    return (draft: ImportDraft, ...args: Args): Result => {
      if (draft.status === 'idle') draft.heldQuestion = questionOf(draft);
      return action(draft, ...args);
    };
  }

  function scanReceipt({ item, needsManualAmount, formData, bankAmount }: ImportDraft) {
    router.push({
      name: ROUTE_NAMES.SCAN_RECEIPT,
      query: {
        importedId: item.id,
        expectedAmount: String(needsManualAmount ? formData.amount : bankAmount),
        // Валюта нужна, чтобы не считать «сбор по операции» между разными валютами
        expectedCurrency: item.currency,
      },
    });
  }

  return {
    userId,
    baseCurrency,
    accounts,
    debts,
    profile: profileQuery.profile,
    dashboardSettings: profileQuery.dashboardSettings,
    updateDashboardSettings: profileQuery.updateDashboardSettings,
    sortOrder,
    toggleSortOrder,

    isLoading,
    loadFailed,
    retryLoading,

    drafts: store.drafts,
    batch: store.batch,
    /** Операция ещё ждёт решения: сервер мог закрыть её вместе со встречной. */
    isPending: (draft: ImportDraft) => items.value.some((item) => item.id === draft.item.id),
    ordered,
    ready,
    asking,

    categoriesFor,
    categoryOf,
    frequentCategoriesFor,
    accountOf,
    accountsFor,
    repaymentGroupsFor,
    repaymentMatchOf,
    cafeThreshold,
    questionsOf,
    questionOf,

    record: holding(recorder.record),
    repay: holding(recorder.repay),
    recordPurchase: holding(recorder.recordPurchase),
    confirmPurchase: recorder.confirmPurchase,
    dismiss: holding(recorder.dismiss),
    openFull: options.openFull,
    scanReceipt,
    sheets: useReviewSheets(),
    leaveFullScreen: (draft: ImportDraft) => draft.leaveFullScreen(references.value),
  };
}

export type ImportReview = ReturnType<typeof useImportReview>;

const REVIEW_KEY: InjectionKey<ImportReview> = Symbol('import-review');

export function provideImportReview(options: Parameters<typeof useImportReview>[0]): ImportReview {
  const review = useImportReview(options);
  provide(REVIEW_KEY, review);
  return review;
}

export function injectImportReview(): ImportReview {
  const review = inject(REVIEW_KEY);
  if (!review) throw new Error('Import review is not provided');
  return review;
}
