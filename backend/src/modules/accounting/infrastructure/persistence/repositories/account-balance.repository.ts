import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, In } from 'typeorm';
import {
  IAccountBalanceRepository,
  AccountBalanceData,
} from '../../../domain/repositories/account-balance.repository.interface';
import { AccountBalanceOrmEntity } from '../typeorm/account-balance.orm-entity';
import { roundToCurrency } from '../../../../../shared/domain/value-objects';

@Injectable()
export class AccountBalanceRepository implements IAccountBalanceRepository {
  constructor(
    @InjectRepository(AccountBalanceOrmEntity)
    private readonly ormRepository: Repository<AccountBalanceOrmEntity>,
  ) {}

  async findByAccountId(accountId: string): Promise<AccountBalanceData[]> {
    const entities = await this.ormRepository.find({
      where: { accountId },
      order: { currency: 'ASC' },
    });

    return entities.map((e) => this.toData(e));
  }

  async findByAccountIds(accountIds: string[]): Promise<AccountBalanceData[]> {
    if (accountIds.length === 0) {
      return [];
    }

    const entities = await this.ormRepository.find({
      where: { accountId: In(accountIds) },
      order: { accountId: 'ASC', currency: 'ASC' },
    });

    return entities.map((e) => this.toData(e));
  }

  async findByAccountIdAndCurrency(
    accountId: string,
    currency: string,
  ): Promise<AccountBalanceData | null> {
    const entity = await this.ormRepository.findOne({
      where: { accountId, currency },
    });

    return entity ? this.toData(entity) : null;
  }

  async upsert(accountId: string, currency: string, balance: number): Promise<AccountBalanceData> {
    // Пишем мимо агрегата, поэтому округляем здесь: колонка хранит 8 знаков для любой валюты
    await this.ormRepository.upsert(
      { accountId, currency, balance: roundToCurrency(balance, currency) },
      ['accountId', 'currency'],
    );

    const entity = await this.ormRepository.findOne({
      where: { accountId, currency },
    });

    return this.toData(entity!);
  }

  async createMany(
    accountId: string,
    balances: { currency: string; balance: number }[],
  ): Promise<AccountBalanceData[]> {
    if (balances.length === 0) {
      return this.findByAccountId(accountId);
    }

    const records = balances.map((b) => ({
      accountId,
      currency: b.currency,
      balance: roundToCurrency(b.balance, b.currency),
    }));

    await this.ormRepository.upsert(records, ['accountId', 'currency']);

    return this.findByAccountId(accountId);
  }

  async updateByDelta(
    accountId: string,
    currency: string,
    delta: number,
  ): Promise<AccountBalanceData | null> {
    // Atomic update to avoid race conditions
    const result = await this.ormRepository
      .createQueryBuilder()
      .update(AccountBalanceOrmEntity)
      .set({ balance: () => `balance + :delta` })
      .where('accountId = :accountId AND currency = :currency', {
        accountId,
        currency,
        delta: roundToCurrency(delta, currency),
      })
      .returning('*')
      .execute();

    const rows = result.raw as Array<{
      id: string;
      account_id: string;
      currency: string;
      balance: string;
      created_at: Date;
    }>;
    const raw = rows[0];
    if (!raw) {
      return null;
    }

    return {
      id: raw.id,
      accountId: raw.account_id,
      currency: raw.currency,
      balance: Number(raw.balance),
      createdAt: raw.created_at,
    };
  }

  async delete(accountId: string, currency: string): Promise<void> {
    await this.ormRepository.delete({ accountId, currency });
  }

  async deleteByAccountId(accountId: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(AccountBalanceOrmEntity) : this.ormRepository;
    await repo.delete({ accountId });
  }

  async findCurrenciesInUse(): Promise<string[]> {
    const rows = await this.ormRepository
      .createQueryBuilder('b')
      .select('DISTINCT b.currency', 'currency')
      .getRawMany<{ currency: string }>();
    return rows.map((row) => row.currency);
  }

  async findUserIdsWithCrypto(): Promise<string[]> {
    const rows = await this.ormRepository
      .createQueryBuilder('b')
      .innerJoin('b.account', 'a')
      .select('DISTINCT a.userId', 'userId')
      // Фиат — ровно три буквы; всё остальное на балансах — ключи криптовалют (ADR 0004).
      .where("b.currency !~ '^[A-Z]{3}$'")
      .andWhere('b.balance <> 0')
      .getRawMany<{ userId: string }>();
    return rows.map((row) => row.userId);
  }

  private toData(entity: AccountBalanceOrmEntity): AccountBalanceData {
    return {
      id: entity.id,
      accountId: entity.accountId,
      currency: entity.currency,
      balance: Number(entity.balance),
      createdAt: entity.createdAt,
    };
  }
}
