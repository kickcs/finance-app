export type BudgetDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type BudgetKey = BudgetDigit | '000' | 'backspace' | 'clear';

/** Сотни миллиардов — с запасом для бюджета в сумах, и строка суммы ещё влезает в шторку. */
export const MAX_BUDGET_DIGITS = 12;

/** Сумма после нажатия клавиши; ввод сверх предела отбрасывается целиком. */
export function applyBudgetKey(amount: number, key: BudgetKey): number {
  // Клавиатура целочисленная: дробный бюджет, заданный с компьютера, теряет дробь на первом нажатии.
  const whole = Math.trunc(amount);
  let next: number;
  switch (key) {
    case 'backspace':
      next = Math.floor(whole / 10);
      break;
    case 'clear':
      next = 0;
      break;
    case '000':
      next = whole * 1000;
      break;
    default:
      next = whole * 10 + Number(key);
  }
  return String(next).length > MAX_BUDGET_DIGITS ? amount : next;
}
