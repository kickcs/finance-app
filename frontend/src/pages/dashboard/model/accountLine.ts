import type { AccountWithBalances } from '@/entities/account/model/types';
import { getCreditCardState, isCreditCard } from '@/entities/account/model/creditCard';
import { formatCurrency, isFiatCurrencyCode, MASKED_AMOUNT } from '@/shared/lib/format/currency';
import { pluralize } from '@/shared/lib/format/pluralize';

export interface AccountLine {
  amount: string;
  meta: string | null;
  /** Кредитка с долгом: красная черта слева и сумма долга. */
  isCardDebt: boolean;
}

interface AccountLineOptions {
  /** Валюта пользователя: в ней сумма идёт без символа, его уже назвал баланс сверху. */
  currency: string;
  /** Стоимость криптосчёта в валюте пользователя; `null` — крипты нет или нет курса. */
  value: number | null;
  hidden: boolean;
}

function money(amount: number, code: string, userCurrency: string): string {
  return formatCurrency(amount, code, { showSymbol: code !== userCurrency });
}

/** Сумма и подпись строки счёта под балансом на главной. */
export function describeAccountLine(
  account: AccountWithBalances,
  { currency, value, hidden }: AccountLineOptions,
): AccountLine {
  const balances = account.balances ?? [];

  if (isCreditCard(account) && balances.length === 1) {
    const [card] = balances;
    const { debt } = getCreditCardState(account, card.balance);
    if (debt > 0) {
      return {
        amount: hidden ? MASKED_AMOUNT : money(-debt, card.currency, currency),
        meta: 'долг по карте',
        isCardDebt: true,
      };
    }
  }

  if (hidden) return { amount: MASKED_AMOUNT, meta: null, isCardDebt: false };

  if (value !== null) {
    return { amount: money(value, currency, currency), meta: null, isCardDebt: false };
  }

  if (balances.length === 0) {
    return { amount: money(0, currency, currency), meta: null, isCardDebt: false };
  }

  // Криптовалюта без курса: показываем её количество, ради неё счёт и открывают.
  const crypto = balances.find((b) => !isFiatCurrencyCode(b.currency) && b.balance !== 0);
  const main = crypto ?? balances.find((b) => b.currency === currency) ?? balances[0];
  const rest = balances.length - 1;

  return {
    amount: money(main.balance, main.currency, currency),
    meta: rest > 0 ? `+${rest} ${pluralize(rest, 'валюта', 'валюты', 'валют')}` : null,
    isCardDebt: false,
  };
}
