import type { AccountWithBalances } from '@/entities/account';
import { isCreditCard } from '@/entities/account/model/creditCard';
import {
  formatCoinQuantity,
  formatUsdEstimate,
  rateLine,
  type RateDeviation,
  type RateSide,
  type SeamView,
} from '@/entities/crypto';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import {
  formatCurrency,
  getCurrencyLabel,
  isFiatCurrencyCode,
  roundAmount,
} from '@/shared/lib/format/currency';
import { toLocalISODate } from '@/shared/lib/date';

/** Предел DTO бэкенда: больше суммы он не примет. */
export const MAX_AMOUNT = 1e12;
/** Уведомление банка приходит не день в день с переводом, но и не через неделю. */
export const LINK_WINDOW_DAYS = 3;

/** Итог проверки билета: что показать в разрезе и можно ли записать. */
export interface AddCryptoCheck {
  seam: SeamView;
  canSubmit: boolean;
}

export interface CoinRef {
  code: string;
  symbol: string;
}

/** Подсказка в разрезе: записать ещё нечего. */
export const idleCheck = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'idle' },
  canSubmit: false,
});

export const errorCheck = (main: string): AddCryptoCheck => ({
  seam: { main, deviation: null, state: 'error' },
  canSubmit: false,
});

export const TOO_BIG = 'Больше 1 трлн не записать';

export const isTooBig = (...amounts: number[]) => amounts.some((amount) => amount > MAX_AMOUNT);

/** Курс в разрезе; без цен курса нет, но записать всё равно можно. */
export function rateCheck(gave: RateSide, got: RateSide): AddCryptoCheck {
  const line = rateLine(gave, got);
  return {
    seam: line ? { ...line, state: 'rate' } : { main: '', deviation: null, state: 'idle' },
    canSubmit: true,
  };
}

/**
 * Сколько можно списать: у кредитки — лимит плюс баланс (минус на ней — уже долг банку). `null` —
 * предела не знаем (кредитка без лимита), проверять нечего.
 */
export function spendableBalance(account: AccountWithBalances, currency: string): number | null {
  const balance = account.balances.find((b) => b.currency === currency)?.balance ?? 0;
  if (!isCreditCard(account)) return balance;
  const limit = account.credit_limit;
  return typeof limit === 'number' && limit > 0 ? limit + balance : null;
}

/**
 * Цена единицы фиата в USD по курсам от основной валюты (`rates[X]` — сколько X за единицу
 * основной). `null` — курса нет.
 */
export function fiatUsdPrice(
  currency: string,
  baseCurrency: string,
  rates: Readonly<Record<string, number>> | null | undefined,
): number | null {
  if (currency === 'USD') return 1;
  if (!rates) return null;
  const usdPerBase = baseCurrency === 'USD' ? 1 : rates.USD;
  if (!usdPerBase) return null;
  if (currency === baseCurrency) return usdPerBase;
  const perBase = rates[currency];
  return perBase ? usdPerBase / perBase : null;
}

export interface TransferCheckInput {
  sent: number;
  sentCurrency: string;
  sentUsdPrice: number | null;
  received: number;
  coin: CoinRef | null;
  coinUsdPrice: number | null;
  sourceName: string;
  /** `null` — предела нет. */
  spendable: number | null;
  /** Сумма из уведомления банка: остаток в приложении ещё не уменьшен, сверять не с чем. */
  linked: boolean;
  /** Место — тот же счёт, что источник. */
  sameAccount: boolean;
}

/** Перевод со счёта: проверки в порядке важности, первая сработавшая занимает разрез. */
export function checkTransfer(input: TransferCheckInput): AddCryptoCheck {
  const { sent, received, coin } = input;
  if (isTooBig(sent, received)) return errorCheck(TOO_BIG);
  if (!(sent > 0 && received > 0)) return idleCheck('Впишите, сколько ушло и пришло');
  if (!coin) return idleCheck('Выберите криптовалюту');

  const sameCurrency = input.sentCurrency === coin.code;
  if (input.sameAccount && sameCurrency) return errorCheck('Тот же счёт и та же криптовалюта');

  if (!input.linked && input.spendable !== null && sent > input.spendable) {
    return errorCheck(
      input.spendable > 0
        ? `На «${input.sourceName}» только ${formatCurrency(input.spendable, input.sentCurrency)}`
        : `На «${input.sourceName}» нет ${getCurrencyLabel(input.sentCurrency)}`,
    );
  }

  // Та же монета с двух сторон: разница — комиссия сети, а курса нет.
  if (sameCurrency) {
    const fee = roundAmount(sent - received, coin.code);
    if (fee < 0) return errorCheck('Пришло больше, чем ушло');
    return {
      seam: {
        main:
          fee === 0
            ? 'Без комиссии сети'
            : `Комиссия сети ${formatCoinQuantity(fee, coin.symbol, input.coinUsdPrice)}`,
        deviation: null,
        state: 'rate',
      },
      canSubmit: true,
    };
  }

  return rateCheck(
    { currency: input.sentCurrency, amount: sent, usdPrice: input.sentUsdPrice },
    { currency: coin.code, amount: received, usdPrice: input.coinUsdPrice },
  );
}

const AVERAGE_PRICE: RateDeviation = {
  text: 'средняя цена',
  short: 'средняя цена',
  tone: 'neutral',
};

/** «Уже было»: уплаченное необязательно, без него позицию оценят по курсу. */
export function checkOpening(input: {
  paidUsd: number;
  received: number;
  coin: CoinRef | null;
  coinUsdPrice: number | null;
}): AddCryptoCheck {
  const { paidUsd, received, coin } = input;
  if (isTooBig(paidUsd, received)) return errorCheck(TOO_BIG);
  if (received > 0 && !coin) return idleCheck('Выберите криптовалюту');
  const canSubmit = received > 0 && !!coin;
  if (canSubmit && paidUsd > 0) {
    const line = rateLine(
      { currency: 'USD', amount: paidUsd, usdPrice: 1 },
      { currency: coin.code, amount: received, usdPrice: input.coinUsdPrice },
    );
    if (line)
      return { seam: { main: line.main, deviation: AVERAGE_PRICE, state: 'rate' }, canSubmit };
  }
  return { ...idleCheck('Без суммы оценим по сегодняшнему курсу'), canSubmit };
}

/** Когда произошло списание: у уведомления без разобранной даты — когда оно пришло. */
export function importMoment(item: Pick<ImportedTransaction, 'occurred_at' | 'created_at'>) {
  return item.occurred_at ?? item.created_at;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function calendarDayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

/**
 * Уведомления из подтверждения, которые и есть этот перевод: списание с того же счёта в той же
 * валюте, та же сумма с точностью до единицы, в пределах трёх дней от даты формы. Свежие сверху.
 */
export function findLinkCandidates(
  items: readonly ImportedTransaction[],
  query: { accountId: string; currency: string; amount: number; date: string },
): ImportedTransaction[] {
  if (!(query.amount > 0)) return [];
  return items
    .filter(
      (item) =>
        item.status === 'pending' &&
        item.type === 'expense' &&
        item.suggested_account_id === query.accountId &&
        item.currency === query.currency &&
        item.amount !== null &&
        Math.abs(Math.abs(item.amount) - query.amount) < 1 &&
        calendarDayDistance(toLocalISODate(new Date(importMoment(item))), query.date) <=
          LINK_WINDOW_DAYS,
    )
    .sort((a, b) => Date.parse(importMoment(b)) - Date.parse(importMoment(a)));
}

/** Строка под количеством: «≈ $10,373 по сегодняшнему курсу». `null` — оценить нечем. */
export function usdEstimateLine(quantity: number, usdPrice: number | null): string | null {
  if (!(quantity > 0) || usdPrice === null || !(usdPrice > 0)) return null;
  return `≈ ${formatUsdEstimate(quantity * usdPrice)} по сегодняшнему курсу`;
}

/** Фиатный баланс в основной валюте, иначе первый фиатный, иначе первый любой. */
export function defaultSourceCurrency(
  account: AccountWithBalances,
  baseCurrency: string,
): string | null {
  const { balances } = account;
  return (
    balances.find((b) => b.currency === baseCurrency)?.currency ??
    balances.find((b) => isFiatCurrencyCode(b.currency))?.currency ??
    balances[0]?.currency ??
    null
  );
}
