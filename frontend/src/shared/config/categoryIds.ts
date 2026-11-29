/** Canonical category ID constants used across the app for debt, gift, and transfer logic. */
export const CATEGORY_IDS = {
  DEBT_GIVEN: 'debt_given',
  DEBT_TAKEN: 'debt_taken',
  DEBT_RETURN_TO_ME: 'debt_return_to_me',
  DEBT_RETURN_FROM_ME: 'debt_return_from_me',
  DEBT_FORGIVEN: 'debt_forgiven',
  DEBT_OFFSET: 'debt_offset',
  DEBT_WORKED_OFF: 'debt_worked_off',
  GIFTS: 'gifts',
  GIFTS_INCOME: 'gifts_income',
  TRANSFER: 'transfer',
  COMMISSION: 'commission',
  BALANCE_ADJUSTMENT: 'balance_adjustment',
  OPENING_POSITION: 'opening_position',
} as const;
