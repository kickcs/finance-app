// UI
export { default as DebtCard } from './ui/DebtCard.vue';
export { default as DebtCardSkeleton } from './ui/DebtCardSkeleton.vue';
export { default as DebtDetailContent } from './ui/DebtDetailContent.vue';
export { default as DebtSettleButtons } from './ui/DebtSettleButtons.vue';
export { default as DebtPaymentTimeline } from './ui/DebtPaymentTimeline.vue';
export { default as DebtsSummaryCard } from './ui/DebtsSummaryCard.vue';
export { default as PersonDebtRow } from './ui/PersonDebtRow.vue';
export { default as DebtHero } from './ui/DebtHero.vue';
export { default as DebtProgressMeter } from './ui/DebtProgressMeter.vue';
export { default as DebtActionsSheet } from './ui/DebtActionsSheet.vue';
export { default as DueDateField } from './ui/DueDateField.vue';
export { default as DebtDirectionPill } from './ui/DebtDirectionPill.vue';
export { default as MutualDebtCard } from './ui/MutualDebtCard.vue';
export { default as WorkOffField } from './ui/WorkOffField.vue';

// Model/Types
export * from './model/types';
export {
  useDebtFormModel,
  makeDebtFormFields,
  type DebtFormFields,
  type DebtFormModelOptions,
} from './model/useDebtFormModel';
export {
  useDebtCategoryOptions,
  excessCategoriesFor,
  defaultExcessCategoryId,
} from './model/debtCategories';

// Lib
export * from './lib/groupDebtsByPerson';
export {
  foldDebtsIntoPeople,
  foldGroupsIntoPeople,
  type PersonDebtSummary,
  type MutualPosition,
} from './lib/foldDebtsIntoPeople';
export { findClosingRecords, debtHasClosingRecords } from './lib/findClosingRecords';
export { getDebtTitle, quoteDebtTitle } from './lib/debtTitle';
export { sortDebtsOldestFirst } from './lib/sortDebts';
export { settleVerb, workOffLabel, FORGIVE_LABEL } from './lib/settleLabels';
export { sumByCurrency, type CurrencySum } from './lib/sumByCurrency';
export { foldWorkOffRecords, type DebtPaymentRecord } from './lib/foldWorkOffRecords';
export { hasMixedCurrencies } from './lib/closeAllEligibility';
export { SHARED_SETTLEMENT_NOTE, debtHasSettlements } from './lib/sharedSettlementNote';

// API
export { alreadyRecordedToast, type RecordedEntry } from './lib/recordedEntry';
export * from './api';
