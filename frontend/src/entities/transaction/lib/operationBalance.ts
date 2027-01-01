import { isCreditCard } from '@/entities/account/model/creditCard';
import type { AccountWithBalances, Transaction } from '@/shared/api/database.types';
import { isFiatCurrencyCode, roundAmount } from '@/shared/lib/format/currency';
import { firstPartAmount } from './paymentGroup';

/** Деньги операции — всё, от чего зависят остатки счетов. Незаполненная форма тоже подходит. */
export interface OperationMoney {
  type: 'expense' | 'income' | 'transfer';
  accountId: string | null;
  /** Итог операции: при оплате с двух счетов — обе части вместе. */
  amount: number;
  currency: string;
  secondPart?: { accountId: string | null; amount: number } | null;
  toAccountId?: string | null;
  toAmount?: number | null;
  toCurrency?: string | null;
  feeAmount?: number;
  feeType?: 'fixed' | 'percent';
}

/** Сдвиг остатка одного счёта в одной валюте. */
export interface BalanceChange {
  accountId: string;
  currency: string;
  delta: number;
}

const isCrypto = (currency: string | null | undefined) =>
  !!currency && !isFiatCurrencyCode(currency);

/** Сторона в криптовалюте: комиссию сети отражает сумма зачисления, отдельной комиссии нет. */
export function hasCryptoSide(currency: string, toCurrency: string | null | undefined): boolean {
  return isCrypto(currency) || isCrypto(toCurrency);
}

/** Комиссия перевода в валюте списания; 0 — комиссии нет. */
export function transferFee(
  money: Pick<OperationMoney, 'amount' | 'currency' | 'toCurrency' | 'feeAmount' | 'feeType'> & {
    type: OperationMoney['type'] | 'debt';
  },
): number {
  const fee = money.feeAmount ?? 0;
  if (money.type !== 'transfer' || fee <= 0) return 0;
  if (hasCryptoSide(money.currency, money.toCurrency)) return 0;
  return money.feeType === 'percent'
    ? roundAmount((money.amount * fee) / 100, money.currency)
    : fee;
}

/** Что операция сделает с каждым счётом. Пока сумма не введена — ничего. */
export function balanceChanges(money: OperationMoney): BalanceChange[] {
  const { type, accountId, amount, currency, toAccountId, toAmount } = money;
  if (!(amount > 0)) return [];

  const changes: BalanceChange[] = [];
  const add = (id: string | null | undefined, code: string, delta: number) => {
    if (id && delta !== 0) changes.push({ accountId: id, currency: code, delta });
  };

  if (type === 'transfer') {
    add(accountId, currency, -roundAmount(amount + transferFee(money), currency));
    add(toAccountId, money.toCurrency ?? currency, toAmount ?? 0);
    return changes;
  }

  const direction = type === 'income' ? 1 : -1;
  const second = money.secondPart?.amount ?? 0;
  add(accountId, currency, direction * Math.max(0, firstPartAmount(amount, second, currency)));
  add(money.secondPart?.accountId, currency, direction * second);
  return changes;
}

/** То же для записанной строки, по правилу сервера. Пара оплаты — отдельная строка со своим сдвигом. */
export function recordedChanges(row: Transaction): BalanceChange[] {
  if (row.is_informational) return [];
  const { type, account_id: accountId, amount, currency } = row;
  // У корректировки `is_debt_related` значит «минус».
  if (type === 'adjustment') {
    return [{ accountId, currency, delta: row.is_debt_related ? -amount : amount }];
  }
  return balanceChanges({
    type,
    accountId,
    amount,
    currency,
    toAccountId: row.to_account_id,
    toAmount: row.to_amount,
    toCurrency: row.to_currency,
  });
}

export function balanceIn(
  account: AccountWithBalances | null | undefined,
  currency: string,
): number {
  return account?.balances.find((b) => b.currency === currency)?.balance ?? 0;
}

/**
 * Сколько можно списать: у кредитной карты — лимит плюс баланс (минус на ней — уже долг банку).
 * `null` — предела не знаем: лимит не указан или валюта не та, в которой он задан.
 */
export function spendableBalance(account: AccountWithBalances, currency: string): number | null {
  const balance = balanceIn(account, currency);
  if (!isCreditCard(account)) return balance;
  const limit = account.credit_limit;
  const hasLimit = typeof limit === 'number' && limit > 0;
  // Лимит у карты один и относится к её первой валюте.
  const isLimitCurrency = (account.balances[0]?.currency ?? currency) === currency;
  return hasLimit && isLimitCurrency ? roundAmount(limit + balance, currency) : null;
}

/** Строка об остатке счёта: «Останется 500», «Не хватает 300». */
export interface BalanceForecast {
  label: 'Баланс' | 'Доступно' | 'Станет' | 'Останется' | 'Не хватает';
  amount: number;
  isShort: boolean;
}

/** Остаток счёта после операции. Без `changes` — каков он сейчас. */
export function forecastBalance(
  account: AccountWithBalances,
  currency: string,
  changes: readonly BalanceChange[] = [],
): BalanceForecast {
  const balance = balanceIn(account, currency);
  const spendable = spendableBalance(account, currency);
  const delta = changes
    .filter((change) => change.accountId === account.id && change.currency === currency)
    .reduce((sum, change) => sum + change.delta, 0);

  if (delta === 0) {
    const isLimit = isCreditCard(account) && spendable !== null;
    return {
      label: isLimit ? 'Доступно' : 'Баланс',
      amount: spendable ?? balance,
      isShort: false,
    };
  }
  // «Станет» — о балансе счёта, «Останется» — о том, что ещё можно списать.
  if (delta > 0 || spendable === null) {
    return { label: 'Станет', amount: roundAmount(balance + delta, currency), isShort: false };
  }
  const left = roundAmount(spendable + delta, currency);
  return left < 0
    ? { label: 'Не хватает', amount: -left, isShort: true }
    : { label: 'Останется', amount: left, isShort: false };
}
