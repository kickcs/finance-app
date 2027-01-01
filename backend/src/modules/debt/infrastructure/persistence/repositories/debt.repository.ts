import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Debt } from '../../../domain/aggregates/debt';
import { IDebtRepository } from '../../../domain/repositories';
import { DebtOrmEntity } from '../typeorm/debt.orm-entity';
import { DebtMapper } from '../mappers/debt.mapper';

@Injectable()
export class DebtRepository implements IDebtRepository {
  constructor(
    @InjectRepository(DebtOrmEntity)
    private readonly ormRepository: Repository<DebtOrmEntity>,
  ) {}

  private repo(manager?: EntityManager): Repository<DebtOrmEntity> {
    return manager ? manager.getRepository(DebtOrmEntity) : this.ormRepository;
  }

  async findById(id: string, manager?: EntityManager): Promise<Debt | null> {
    const ormEntity = await this.repo(manager).findOne({ where: { id } });
    if (!ormEntity) return null;
    return DebtMapper.toDomain(ormEntity);
  }

  async findByIds(ids: readonly string[], manager?: EntityManager): Promise<Debt[]> {
    if (ids.length === 0) return [];
    const ormEntities = await this.repo(manager).find({ where: { id: In([...ids]) } });
    return ormEntities.map((entity) => DebtMapper.toDomain(entity));
  }

  async findByIdsForUpdate(
    ids: readonly string[],
    userId: string,
    manager: EntityManager,
  ): Promise<Debt[]> {
    if (ids.length === 0) return [];
    const ormEntities = await this.repo(manager)
      .createQueryBuilder('d')
      .setLock('pessimistic_write')
      .where('d.id IN (:...ids)', { ids })
      .andWhere('d.userId = :userId', { userId })
      .orderBy('d.id', 'ASC')
      .getMany();
    return ormEntities.map((entity) => DebtMapper.toDomain(entity));
  }

  async findByUserId(userId: string, status?: 'active' | 'closed'): Promise<Debt[]> {
    const ormEntities = await this.ormRepository.find({
      where: {
        userId,
        ...(status ? { isClosed: status === 'closed' } : {}),
      },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    return ormEntities.map((entity) => DebtMapper.toDomain(entity));
  }

  async findByTransactionId(transactionId: string): Promise<Debt | null> {
    const ormEntity = await this.ormRepository.findOne({
      where: { transactionId },
    });
    if (!ormEntity) return null;
    return DebtMapper.toDomain(ormEntity);
  }

  async findActiveByPerson(
    userId: string,
    personName: string,
    currency: string,
    manager?: EntityManager,
  ): Promise<Debt[]> {
    const ormEntities = await this.repo(manager).find({
      where: { userId, currency, isClosed: false },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return ormEntities
      .map((entity) => DebtMapper.toDomain(entity))
      .filter((debt) => debt.isWith(personName));
  }

  async relinkSourceTransaction(
    fromTransactionId: string,
    toTransactionId: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.repo(manager).update(
      { sourceTransactionId: fromTransactionId },
      { sourceTransactionId: toTransactionId },
    );
  }

  async save(debt: Debt, manager?: EntityManager): Promise<Debt> {
    const ormEntity = DebtMapper.toOrm(debt);
    const savedEntity = await this.repo(manager).save(ormEntity);
    return DebtMapper.toDomain(savedEntity);
  }

  async delete(id: string, manager?: EntityManager): Promise<void> {
    await this.repo(manager).delete(id);
  }

  async exists(id: string): Promise<boolean> {
    const count = await this.ormRepository.count({ where: { id } });
    return count > 0;
  }
}
