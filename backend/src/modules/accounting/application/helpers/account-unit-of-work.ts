import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Account } from '../../domain/aggregates/account';
import type { IAccountRepository } from '../../domain/repositories/account.repository.interface';
import type { BalanceEffect } from '../../domain/services/balance-calculation.service';

/**
 * Счета, остатки которых меняет одна транзакция БД: каждый под замком и в одном экземпляре,
 * иначе второе сохранение затрёт первое.
 */
export class AccountUnitOfWork {
  private readonly accounts = new Map<string, Account>();

  constructor(
    private readonly accountRepository: IAccountRepository,
    private readonly manager: EntityManager,
    private readonly userId: string,
  ) {}

  /** Запирает заранее все счета операции; вызывать до `getForChange`, если их больше одного. */
  async lock(accountIds: readonly (string | null | undefined)[]): Promise<void> {
    const ids = accountIds.filter((id): id is string => !!id);
    await this.accountRepository.lockForUpdate(ids, this.manager);
  }

  /** Свой счёт, который сохранит `saveChanged`; несуществующий — 404, чужой — 403. */
  async getForChange(accountId: string): Promise<Account> {
    const cached = this.accounts.get(accountId);
    if (cached) return cached;

    const account = await this.accountRepository.findByIdForUpdate(accountId, this.manager);
    if (!account) throw new NotFoundException('Account not found');
    if (account.userId !== this.userId) {
      throw new ForbiddenException('Account does not belong to user');
    }
    this.accounts.set(accountId, account);
    return account;
  }

  async apply(deltas: BalanceEffect[]): Promise<void> {
    await this.lock(deltas.map((delta) => delta.accountId));
    for (const { accountId, currency, delta } of deltas) {
      (await this.getForChange(accountId)).applyDelta(delta, currency);
    }
  }

  /** По одному, последовательно: транзакция БД идёт по одному соединению. */
  async saveChanged(): Promise<Account[]> {
    const accounts = [...this.accounts.values()];
    for (const account of accounts) {
      await this.accountRepository.save(account, this.manager);
    }
    return accounts;
  }
}
