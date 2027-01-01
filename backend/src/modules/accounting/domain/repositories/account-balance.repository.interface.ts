import type { EntityManager } from 'typeorm';
import type { BalanceHistory } from '../services/balance-history';

export const ACCOUNT_BALANCE_REPOSITORY = Symbol('ACCOUNT_BALANCE_REPOSITORY');

export interface AccountBalanceData {
  id: string;
  accountId: string;
  currency: string;
  balance: number;
  createdAt: Date;
}

export interface IAccountBalanceRepository {
  findByAccountId(accountId: string): Promise<AccountBalanceData[]>;
  findByAccountIds(accountIds: string[]): Promise<AccountBalanceData[]>;
  findByAccountIdAndCurrency(
    accountId: string,
    currency: string,
  ): Promise<AccountBalanceData | null>;
  /** Остаток счёта на любой момент не раньше `since`; `null` — счёт не ведёт эту валюту. */
  findHistory(
    accountId: string,
    currency: string,
    since: Date,
    manager?: EntityManager,
  ): Promise<BalanceHistory | null>;
  upsert(accountId: string, currency: string, balance: number): Promise<AccountBalanceData>;
  createMany(
    accountId: string,
    balances: { currency: string; balance: number }[],
  ): Promise<AccountBalanceData[]>;
  updateByDelta(
    accountId: string,
    currency: string,
    delta: number,
  ): Promise<AccountBalanceData | null>;
  delete(accountId: string, currency: string): Promise<void>;
  deleteByAccountId(accountId: string, manager?: EntityManager): Promise<void>;
  /** Валюты, которые лежат хоть на одном счёте любого пользователя. */
  findCurrenciesInUse(): Promise<string[]>;
  /** Пользователи, у которых на каком-нибудь счёте лежит ненулевой остаток криптовалюты. */
  findUserIdsWithCrypto(): Promise<string[]>;
}
