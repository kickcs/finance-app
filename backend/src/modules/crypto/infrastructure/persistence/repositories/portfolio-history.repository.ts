import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  IPortfolioHistoryRepository,
  PortfolioValuePoint,
} from '../../../domain/repositories/portfolio-history.repository.interface';
import { PortfolioValueSnapshotOrmEntity } from '../typeorm/portfolio-value-snapshot.orm-entity';

@Injectable()
export class PortfolioHistoryRepository implements IPortfolioHistoryRepository {
  constructor(
    @InjectRepository(PortfolioValueSnapshotOrmEntity)
    private readonly ormRepository: Repository<PortfolioValueSnapshotOrmEntity>,
  ) {}

  async save(userId: string, point: PortfolioValuePoint): Promise<void> {
    await this.ormRepository.upsert(
      { userId, date: point.date, usdValue: String(point.usdValue) },
      ['userId', 'date'],
    );
  }

  async findByUser(userId: string): Promise<PortfolioValuePoint[]> {
    const rows = await this.ormRepository.find({ where: { userId }, order: { date: 'ASC' } });
    return rows.map((row) => ({ date: row.date, usdValue: Number(row.usdValue) }));
  }
}
