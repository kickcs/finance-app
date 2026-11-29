import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CqrsModule } from '@nestjs/cqrs';
import { ExchangeModule } from '../exchange/exchange.module';
import { CRYPTO_CATALOG_PROVIDER } from './domain/crypto-catalog.provider';
import { CRYPTO_CURRENCY_REPOSITORY } from './domain/repositories/crypto-currency.repository.interface';
import { PORTFOLIO_HISTORY_REPOSITORY } from './domain/repositories/portfolio-history.repository.interface';
import { CommandHandlers } from './application/commands';
import { QueryHandlers } from './application/queries';
import { CryptoCatalogService } from './application/services/crypto-catalog.service';
import { CryptoRateSyncScheduler } from './application/services/crypto-rate-sync.scheduler';
import { PortfolioSnapshotScheduler } from './application/services/portfolio-snapshot.scheduler';
import { UsdValuationService } from './application/services/usd-valuation.service';
import { CoinGeckoClient } from './infrastructure/external/coingecko.client';
import { CryptoCurrencyOrmEntity } from './infrastructure/persistence/typeorm/crypto-currency.orm-entity';
import { CryptoCurrencyRepository } from './infrastructure/persistence/repositories/crypto-currency.repository';
import { PortfolioValueSnapshotOrmEntity } from './infrastructure/persistence/typeorm/portfolio-value-snapshot.orm-entity';
import { PortfolioHistoryRepository } from './infrastructure/persistence/repositories/portfolio-history.repository';
import { CryptoController } from './presentation/controllers/crypto.controller';

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([CryptoCurrencyOrmEntity, PortfolioValueSnapshotOrmEntity]),
    ExchangeModule,
  ],
  controllers: [CryptoController],
  providers: [
    { provide: CRYPTO_CATALOG_PROVIDER, useClass: CoinGeckoClient },
    { provide: CRYPTO_CURRENCY_REPOSITORY, useClass: CryptoCurrencyRepository },
    { provide: PORTFOLIO_HISTORY_REPOSITORY, useClass: PortfolioHistoryRepository },
    CryptoCatalogService,
    CryptoRateSyncScheduler,
    PortfolioSnapshotScheduler,
    UsdValuationService,
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [UsdValuationService],
})
export class CryptoModule {}
