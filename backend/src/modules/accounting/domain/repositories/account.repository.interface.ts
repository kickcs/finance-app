import type { EntityManager } from 'typeorm';
import type { Account } from '../aggregates/account';

export const ACCOUNT_REPOSITORY = Symbol('ACCOUNT_REPOSITORY');

/**
 * Account Repository Interface
 */
export interface IAccountRepository {
  findById(id: string): Promise<Account | null>;
  findByUserId(userId: string): Promise<Account[]>;
  /** Только для показа: остаток, который собираются менять, читает `findByIdForUpdate`. */
  findByIdWithBalances(id: string): Promise<Account | null>;
  /**
   * Счёт под замком до конца транзакции. `save` пишет остаток готовым числом, поэтому без замка
   * параллельная операция сохранила бы свой остаток поверх чужого.
   */
  findByIdForUpdate(id: string, manager: EntityManager): Promise<Account | null>;
  /**
   * Запирает сразу все счета операции в порядке id: встречные переводы не ждут друг друга по кругу.
   * Нужен перед `findByIdForUpdate`, если счетов больше одного.
   */
  lockForUpdate(ids: readonly string[], manager: EntityManager): Promise<void>;
  findAllWithBalances(userId: string): Promise<Account[]>;
  /** Pass `manager` to participate in an open DB transaction. */
  save(account: Account, manager?: EntityManager): Promise<Account>;
  delete(id: string, manager?: EntityManager): Promise<void>;
  /**
   * Чей счёт; `null` — счёта нет. Внутри открытой транзакции передавайте `manager`: иначе запрос
   * займёт второе соединение пула.
   */
  findOwner(id: string, manager?: EntityManager): Promise<string | null>;
  updateOrder(accountIds: string[]): Promise<void>;
}
