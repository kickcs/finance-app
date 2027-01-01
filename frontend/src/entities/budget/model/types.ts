export interface BudgetResponse {
  id: string;
  userId: string;
  year: number | null;
  month: number | null;
  amount: number;
  currency: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetCurrentResponse {
  budget: BudgetResponse;
  spent: number;
  remaining: number;
  percentage: number;
  /** Часть трат без курса в `spent` не вошла. */
  isIncomplete?: boolean;
}
