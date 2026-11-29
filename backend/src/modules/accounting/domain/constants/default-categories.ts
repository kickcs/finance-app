export interface DefaultCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: 'expense' | 'income' | 'transfer' | 'adjustment';
}

export const EXPENSE_CATEGORIES: DefaultCategory[] = [
  {
    id: 'groceries',
    name: 'Продукты',
    icon: 'shopping_basket',
    color: '#10b981',
    type: 'expense',
  },
  {
    id: 'transport',
    name: 'Транспорт',
    icon: 'directions_car',
    color: '#3b82f6',
    type: 'expense',
  },
  {
    id: 'health',
    name: 'Здоровье',
    icon: 'cardiology',
    color: '#f43f5e',
    type: 'expense',
  },
  {
    id: 'housing',
    name: 'Жилье',
    icon: 'cottage',
    color: '#6366f1',
    type: 'expense',
  },
  {
    id: 'cafe',
    name: 'Кафе',
    icon: 'restaurant',
    color: '#f97316',
    type: 'expense',
  },
  {
    id: 'entertainment',
    name: 'Досуг',
    icon: 'movie',
    color: '#a855f7',
    type: 'expense',
  },
  {
    id: 'gifts',
    name: 'Подарки',
    icon: 'volunteer_activism',
    color: '#ec4899',
    type: 'expense',
  },
  {
    id: 'education',
    name: 'Образование',
    icon: 'school',
    color: '#06b6d4',
    type: 'expense',
  },
  {
    id: 'family',
    name: 'Семья',
    icon: 'family_restroom',
    color: '#14b8a6',
    type: 'expense',
  },
  {
    id: 'sport',
    name: 'Спорт',
    icon: 'fitness_center',
    color: '#84cc16',
    type: 'expense',
  },
  {
    id: 'travel',
    name: 'Путешествия',
    icon: 'flight',
    color: '#f59e0b',
    type: 'expense',
  },
  {
    id: 'other_expense',
    name: 'Другое',
    icon: 'more_horiz',
    color: '#64748b',
    type: 'expense',
  },
];

export const INCOME_CATEGORIES: DefaultCategory[] = [
  {
    id: 'salary',
    name: 'Зарплата',
    icon: 'payments',
    color: '#10b981',
    type: 'income',
  },
  {
    id: 'freelance',
    name: 'Фриланс',
    icon: 'work',
    color: '#3b82f6',
    type: 'income',
  },
  {
    id: 'investments',
    name: 'Инвестиции',
    icon: 'trending_up',
    color: '#a855f7',
    type: 'income',
  },
  {
    id: 'gifts_income',
    name: 'Подарки',
    icon: 'redeem',
    color: '#ec4899',
    type: 'income',
  },
  {
    id: 'cashback',
    name: 'Кэшбек',
    icon: 'credit_score',
    color: '#f59e0b',
    type: 'income',
  },
  {
    id: 'other_income',
    name: 'Другое',
    icon: 'more_horiz',
    color: '#64748b',
    type: 'income',
  },
];

const DEBT_CATEGORIES: DefaultCategory[] = [
  {
    id: 'debt_given',
    name: 'Дал в долг',
    icon: 'arrow_upward',
    color: '#f59e0b',
    type: 'expense',
  },
  {
    id: 'debt_taken',
    name: 'Взял в долг',
    icon: 'arrow_downward',
    color: '#8b5cf6',
    type: 'income',
  },
  {
    id: 'debt_return_to_me',
    name: 'Возврат долга (мне)',
    icon: 'reply',
    color: '#10b981',
    type: 'income',
  },
  {
    id: 'debt_return_from_me',
    name: 'Возврат долга (от меня)',
    icon: 'reply_all',
    color: '#ef4444',
    type: 'expense',
  },
];

const TRANSFER_CATEGORY: DefaultCategory = {
  id: 'transfer',
  name: 'Перевод',
  icon: 'swap_horiz',
  color: '#6366f1',
  type: 'transfer',
};

export const DEBT_CATEGORY_IDS = {
  GIVEN: 'debt_given',
  TAKEN: 'debt_taken',
  RETURN_TO_ME: 'debt_return_to_me',
  RETURN_FROM_ME: 'debt_return_from_me',
  FORGIVEN: 'debt_forgiven',
  OFFSET: 'debt_offset',
  WORKED_OFF: 'debt_worked_off',
} as const;

/**
 * Категории, которые существуют только как информационные отметки: они видны в
 * ленте, но не двигают баланс и не попадают в аналитику.
 */
export const INFORMATIONAL_ONLY_CATEGORY_IDS: readonly string[] = [
  DEBT_CATEGORY_IDS.FORGIVEN,
  DEBT_CATEGORY_IDS.OFFSET,
  DEBT_CATEGORY_IDS.WORKED_OFF,
];

/** Типизируется как `string[]`, а не union: с ним сверяют произвольные категории. */
export const ALL_DEBT_CATEGORY_IDS: readonly string[] = Object.values(DEBT_CATEGORY_IDS);

/**
 * Комиссия за перевод — всегда отдельный расход, а не часть суммы операции.
 * Категория и подпись живут здесь, потому что комиссию заводят два модуля:
 * перевод в accounting и выдача долга в debt.
 */
export const FEE_CATEGORY_ID = 'commission';
export const FEE_DESCRIPTION = 'Комиссия за перевод';

/** Категория, которую получает любой перевод. */
export const TRANSFER_CATEGORY_ID = 'transfer';

/**
 * Synthetic category id returned by analytics for outstanding given-debt balance.
 * Not a real DB category — exists only in API responses to keep
 * sum(categoryBreakdown) === totalExpense identity.
 */
export const UNRETURNED_DEBT_CATEGORY_ID = '__unreturned_debt__';

const ADJUSTMENT_CATEGORY: DefaultCategory = {
  id: 'balance_adjustment',
  name: 'Коррекция баланса',
  icon: 'balance',
  color: '#64748b',
  type: 'adjustment',
};

/**
 * Начальная позиция — криптовалюта, купленная до начала учёта. Это корректировка, а не доход:
 * баланс она двигает, а в доходы и расходы аналитики не попадает.
 */
export const OPENING_POSITION_CATEGORY_ID = 'opening_position';

const OPENING_POSITION_CATEGORY: DefaultCategory = {
  id: OPENING_POSITION_CATEGORY_ID,
  name: 'Начальная позиция',
  icon: 'savings',
  color: '#f59e0b',
  type: 'adjustment',
};

const ALL_DEFAULT_CATEGORIES: DefaultCategory[] = [
  ...EXPENSE_CATEGORIES,
  ...INCOME_CATEGORIES,
  ...DEBT_CATEGORIES,
  TRANSFER_CATEGORY,
  ADJUSTMENT_CATEGORY,
  OPENING_POSITION_CATEGORY,
];

// Map for quick lookup by ID
const DEFAULT_CATEGORIES_MAP = new Map<string, DefaultCategory>(
  ALL_DEFAULT_CATEGORIES.map((cat) => [cat.id, cat]),
);

export function getDefaultCategoryById(id: string): DefaultCategory | undefined {
  return DEFAULT_CATEGORIES_MAP.get(id);
}

/** Служебная категория (перевод, корректировка, долг, только информационная): обычной операции её не выбрать. */
export function isServiceCategoryId(id: string): boolean {
  const builtinType = getDefaultCategoryById(id)?.type;
  return (
    ALL_DEBT_CATEGORY_IDS.includes(id) ||
    INFORMATIONAL_ONLY_CATEGORY_IDS.includes(id) ||
    builtinType === 'transfer' ||
    builtinType === 'adjustment'
  );
}
