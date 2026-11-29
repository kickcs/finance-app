import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CryptoCurrency } from '../../../domain/crypto-currency';
import { ICryptoCurrencyRepository } from '../../../domain/repositories/crypto-currency.repository.interface';
import { CryptoCurrencyOrmEntity } from '../typeorm/crypto-currency.orm-entity';

function toDomain(entity: CryptoCurrencyOrmEntity): CryptoCurrency {
  return {
    catalogId: entity.catalogId,
    symbol: entity.symbol,
    name: entity.name,
    imageUrl: entity.imageUrl,
    isStablecoin: entity.isStablecoin,
    usdChange24h: entity.usdChange24h === null ? null : Number(entity.usdChange24h),
  };
}

@Injectable()
export class CryptoCurrencyRepository implements ICryptoCurrencyRepository {
  constructor(
    @InjectRepository(CryptoCurrencyOrmEntity)
    private readonly ormRepository: Repository<CryptoCurrencyOrmEntity>,
  ) {}

  async findAll(): Promise<CryptoCurrency[]> {
    const entities = await this.ormRepository.find({ order: { symbol: 'ASC' } });
    return entities.map(toDomain);
  }

  async findById(catalogId: string): Promise<CryptoCurrency | null> {
    const entity = await this.ormRepository.findOne({ where: { catalogId } });
    return entity ? toDomain(entity) : null;
  }

  async save(currency: CryptoCurrency): Promise<void> {
    await this.ormRepository.upsert(
      {
        catalogId: currency.catalogId,
        symbol: currency.symbol,
        name: currency.name,
        imageUrl: currency.imageUrl,
        isStablecoin: currency.isStablecoin,
        usdChange24h: currency.usdChange24h === null ? null : String(currency.usdChange24h),
      },
      ['catalogId'],
    );
  }
}
