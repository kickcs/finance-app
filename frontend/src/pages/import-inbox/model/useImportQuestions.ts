import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import type { Debt } from '@/entities/debt';
import { isCafeCategory, resolveCafeThreshold } from './cafeSplit';
import {
  eligibleRepaymentGroupsForImport,
  findRepaymentMatch,
  type RepaymentGroup,
} from './debtRepayment';
import { accountHoldsCurrency, type ImportDraft } from './importDraft';
import { pendingQuestions, type QuestionKind } from './triage';

/** Что спросить об операции: совпадение с долгом, порог кафе и порядок вопросов. */
export function useImportQuestions(options: {
  drafts: ReadonlyMap<string, ImportDraft>;
  debts: MaybeRefOrGetter<Debt[]>;
  /** Порог из профиля: `null` — не спрашивать, `undefined` — ещё не выбирали. */
  cafeSetting: MaybeRefOrGetter<number | null | undefined>;
  baseCurrency: MaybeRefOrGetter<string>;
  accountOf: (draft: ImportDraft) => AccountWithBalances | null;
  /** Счёт, на который легли снятые наличные. */
  cashAccountOf: (draft: ImportDraft) => AccountWithBalances | null;
  categoryOf: (draft: ImportDraft) => Category | null;
}) {
  const repayments = computed(() => {
    const byImport = new Map<string, { groups: RepaymentGroup[]; match: RepaymentGroup | null }>();
    for (const { item } of options.drafts.values()) {
      const groups = eligibleRepaymentGroupsForImport(toValue(options.debts), item);
      byImport.set(item.id, { groups, match: findRepaymentMatch(groups, item) });
    }
    return byImport;
  });
  const repaymentGroupsFor = (draft: ImportDraft) =>
    repayments.value.get(draft.item.id)?.groups ?? [];
  const repaymentMatchOf = (draft: ImportDraft) =>
    repayments.value.get(draft.item.id)?.match ?? null;

  const cafeThreshold = computed(() =>
    resolveCafeThreshold(toValue(options.cafeSetting), toValue(options.baseCurrency)),
  );

  function questionsOf(draft: ImportDraft): QuestionKind[] {
    const category = options.categoryOf(draft);
    const { formData, item, answers } = draft;
    return pendingQuestions(
      {
        recorded: draft.isRecorded,
        importType: item.type,
        merchant: item.merchant,
        isCashWithdrawal: item.is_cash_withdrawal,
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
        accountFits: accountHoldsCurrency(options.accountOf(draft), formData.currency),
        cashAccountFits:
          accountHoldsCurrency(options.cashAccountOf(draft), formData.currency) &&
          formData.toAccountId !== formData.accountId &&
          formData.toCurrency === formData.currency,
        categoryExists: !!category,
        isCafe: !!category && isCafeCategory(category),
        matchesDebt: !!repaymentMatchOf(draft),
        cafeThreshold: cafeThreshold.value,
        baseCurrency: toValue(options.baseCurrency),
      },
    );
  }

  /** Вопрос, который сейчас стоит под операцией; во время записи — тот, с которого она началась. */
  function questionOf(draft: ImportDraft): QuestionKind | null {
    return draft.status === 'idle' ? (questionsOf(draft)[0] ?? null) : draft.heldQuestion;
  }

  return { repaymentGroupsFor, repaymentMatchOf, cafeThreshold, questionsOf, questionOf };
}
