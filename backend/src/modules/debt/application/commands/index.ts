export * from './create-debt/create-debt.command';
export * from './create-debt/create-debt.handler';
export * from './issue-debt/issue-debt.command';
export * from './issue-debt/issue-debt.handler';
export * from './split-expense/split-expense.command';
export * from './split-expense/split-expense.handler';
export * from './change-split/change-split.command';
export * from './change-split/change-split.handler';
export * from './update-debt/update-debt.command';
export * from './update-debt/update-debt.handler';
export * from './delete-debt/delete-debt.command';
export * from './delete-debt/delete-debt.handler';
export * from './reopen-debt/reopen-debt.command';
export * from './reopen-debt/reopen-debt.handler';
export * from './reverse-settlement/reverse-settlement.command';
export * from './reverse-settlement/reverse-settlement.handler';
export * from './offset-debts/offset-debts.command';
export * from './pay-debt/pay-debt.command';
export * from './close-all-debts/close-all-debts.command';
export * from './offset-debts/offset-debts.handler';
export * from './pay-debt/pay-debt.handler';
export * from './close-all-debts/close-all-debts.handler';

import { CreateDebtHandler } from './create-debt/create-debt.handler';
import { IssueDebtHandler } from './issue-debt/issue-debt.handler';
import { SplitExpenseHandler } from './split-expense/split-expense.handler';
import { ChangeSplitHandler } from './change-split/change-split.handler';
import { UpdateDebtHandler } from './update-debt/update-debt.handler';
import { DeleteDebtHandler } from './delete-debt/delete-debt.handler';
import { ReopenDebtHandler } from './reopen-debt/reopen-debt.handler';
import { OffsetDebtsHandler } from './offset-debts/offset-debts.handler';
import { PayDebtHandler } from './pay-debt/pay-debt.handler';
import { CloseAllDebtsHandler } from './close-all-debts/close-all-debts.handler';
import { ReverseSettlementHandler } from './reverse-settlement/reverse-settlement.handler';

export const CommandHandlers = [
  CreateDebtHandler,
  IssueDebtHandler,
  SplitExpenseHandler,
  ChangeSplitHandler,
  UpdateDebtHandler,
  DeleteDebtHandler,
  ReopenDebtHandler,
  OffsetDebtsHandler,
  PayDebtHandler,
  CloseAllDebtsHandler,
  ReverseSettlementHandler,
];
