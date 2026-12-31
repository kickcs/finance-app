import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Account } from '../../../domain/aggregates/account';
import { IAccountRepository } from '../../../domain/repositories/account.repository.interface';
import { AccountOrmEntity } from '../typeorm/account.orm-entity';
import { AccountBalanceOrmEntity } from '../typeorm/account-balance.orm-entity';
import { AccountMapper } from '../mappers/account.mapper';

@Injectable()
export class AccountRepository implements IAccountRepository {
  constructor(
    @InjectRepository(AccountOrmEntity)
    private readonly ormRepository: Repository<AccountOrmEntity>,
    @InjectRepository(AccountBalanceOrmEntity)
    private readonly balanceOrmRepository: Repository<AccountBalanceOrmEntity>,
  ) {}

  async findById(id: string): Promise<Account | null> {
    const ormEntity = await this.ormRepository.findOne({
      where: { id },
    });

    if (!ormEntity) {
      return null;
    }

    return AccountMapper.toDomain(ormEntity);
  }

  async findByUserId(userId: string): Promise<Account[]> {
    const ormEntities = await this.ormRepository.find({
      where: { userId },
      order: { order: 'ASC', createdAt: 'ASC' },
    });

    return ormEntities.map((entity) => AccountMapper.toDomain(entity));
  }

  async findByIdWithBalances(id: string): Promise<Account | null> {
    return this.readWithBalances(this.ormRepository, id);
  }

  async findByIdForUpdate(id: string, manager: EntityManager): Promise<Account | null> {
    // Замок отдельным запросом: остаток, прочитанный вместе с ним, был бы снят до ожидания.
    await this.lockForUpdate([id], manager);
    return this.readWithBalances(manager.getRepository(AccountOrmEntity), id);
  }

  async lockForUpdate(ids: readonly string[], manager: EntityManager): Promise<void> {
    if (ids.length === 0) return;
    await manager
      .getRepository(AccountOrmEntity)
      .createQueryBuilder('a')
      .select('a.id')
      .where('a.id IN (:...ids)', { ids: [...new Set(ids)] })
      .orderBy('a.id', 'ASC')
      // NO KEY: вставка операций и долгов со ссылкой на счёт замка не ждёт.
      .setLock('for_no_key_update')
      .getMany();
  }

  private async readWithBalances(
    repo: Repository<AccountOrmEntity>,
    id: string,
  ): Promise<Account | null> {
    const ormEntity = await repo.findOne({ where: { id }, relations: ['balances'] });
    return ormEntity ? AccountMapper.toDomain(ormEntity) : null;
  }

  async findAllWithBalances(userId: string): Promise<Account[]> {
    const ormEntities = await this.ormRepository.find({
      where: { userId },
      relations: ['balances'],
      order: { order: 'ASC', createdAt: 'ASC' },
    });

    return ormEntities.map((entity) => AccountMapper.toDomain(entity));
  }

  async save(account: Account, manager?: EntityManager): Promise<Account> {
    const accountRepo = manager ? manager.getRepository(AccountOrmEntity) : this.ormRepository;
    const balanceRepo = manager
      ? manager.getRepository(AccountBalanceOrmEntity)
      : this.balanceOrmRepository;
    const ormEntity = AccountMapper.toOrm(account);

    // Save account first
    await accountRepo.save({
      id: ormEntity.id,
      userId: ormEntity.userId,
      name: ormEntity.name,
      balance: ormEntity.balance,
      currency: ormEntity.currency,
      icon: ormEntity.icon,
      color: ormEntity.color,
      type: ormEntity.type,
      order: ormEntity.order,
      creditLimit: ormEntity.creditLimit,
      gracePeriodDays: ormEntity.gracePeriodDays,
      billingDay: ormEntity.billingDay,
      totalAmount: ormEntity.totalAmount,
      interestRate: ormEntity.interestRate,
      monthlyPayment: ormEntity.monthlyPayment,
      startDate: ormEntity.startDate,
      endDate: ormEntity.endDate,
      maturityDate: ormEntity.maturityDate,
      isReplenishable: ormEntity.isReplenishable,
      isWithdrawable: ormEntity.isWithdrawable,
    });

    // Only upsert balances if they are present
    if (ormEntity.balances?.length > 0) {
      const balanceRecords = ormEntity.balances.map((balance) => ({
        id: balance.id,
        accountId: ormEntity.id,
        currency: balance.currency,
        balance: balance.balance,
      }));
      await balanceRepo.upsert(balanceRecords, ['accountId', 'currency']);
    }

    // Return the domain object directly instead of re-fetching from DB
    return account;
  }

  async delete(id: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(AccountOrmEntity) : this.ormRepository;
    await repo.delete(id);
  }

  async exists(id: string, manager?: EntityManager): Promise<boolean> {
    const repo = manager ? manager.getRepository(AccountOrmEntity) : this.ormRepository;
    const count = await repo.count({ where: { id } });
    return count > 0;
  }

  async existsForUser(id: string, userId: string, manager?: EntityManager): Promise<boolean> {
    const repo = manager ? manager.getRepository(AccountOrmEntity) : this.ormRepository;
    const count = await repo.count({ where: { id, userId } });
    return count > 0;
  }

  async updateOrder(accountIds: string[]): Promise<void> {
    if (accountIds.length === 0) return;

    // Batch update using a single query with CASE WHEN
    const whenClauses = accountIds
      .map((_, index) => `WHEN id = $${index + 1} THEN ${index}`)
      .join(' ');

    await this.ormRepository.query(
      `UPDATE "accounts" SET "order" = CASE ${whenClauses} END WHERE "id" IN (${accountIds.map((_, i) => `$${i + 1}`).join(', ')})`,
      accountIds,
    );
  }
}
