import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { AccountOrmEntity } from '../../src/modules/accounting/infrastructure/persistence/typeorm/account.orm-entity';
import { TransactionOrmEntity } from '../../src/modules/accounting/infrastructure/persistence/typeorm/transaction.orm-entity';
import { DebtOrmEntity } from '../../src/modules/debt/infrastructure/persistence/typeorm/debt.orm-entity';
import { ProfileOrmEntity } from '../../src/modules/identity/infrastructure/persistence/typeorm';
import {
  CRYPTO_CATALOG_PROVIDER,
  type CryptoCatalogCoin,
  type CryptoImage,
  CryptoProviderUnavailableError,
  type CryptoQuote,
  type ICryptoCatalogProvider,
} from '../../src/modules/crypto/domain/crypto-catalog.provider';
import { cryptoKeyFromCatalogId } from '../../src/modules/crypto/domain/crypto-key';
import { CryptoRateSyncScheduler } from '../../src/modules/crypto/application/services/crypto-rate-sync.scheduler';
import {
  EXCHANGE_RATE_CACHE,
  type IExchangeRateCache,
} from '../../src/modules/exchange/application/services/exchange-rate-cache.service';
import { ExchangeRate } from '../../src/modules/exchange/domain/aggregates';

/** Курс стейблкоина в тестах: задаётся явно, а не берётся из общей базы. */
export const STABLECOIN_TEST_RATE = 0.9998;

/** Каталог вместо CoinGecko: тесты в сеть не ходят. */
export class FakeCryptoCatalog implements ICryptoCatalogProvider {
  unavailable = false;
  readonly searchResults = new Map<string, CryptoCatalogCoin[]>();
  readonly quotes = new Map<string, CryptoQuote>();
  readonly searchCalls: string[] = [];
  readonly quoteCalls: string[][] = [];
  readonly imageCalls: string[] = [];

  async search(query: string): Promise<CryptoCatalogCoin[]> {
    this.searchCalls.push(query);
    this.assertAvailable();
    return Promise.resolve(this.searchResults.get(query) ?? []);
  }

  async fetchQuotes(ids: string[]): Promise<CryptoQuote[]> {
    this.quoteCalls.push([...ids].sort());
    this.assertAvailable();
    return Promise.resolve(
      ids.map((id) => this.quotes.get(id)).filter((q): q is CryptoQuote => !!q),
    );
  }

  async fetchImage(url: string): Promise<CryptoImage> {
    this.imageCalls.push(url);
    this.assertAvailable();
    return Promise.resolve({ body: Buffer.from(url), contentType: 'image/png' });
  }

  private assertAvailable(): void {
    if (this.unavailable) throw new CryptoProviderUnavailableError('offline');
  }
}

export interface CryptoTestContext {
  app: INestApplication;
  dataSource: DataSource;
  catalog: FakeCryptoCatalog;
  userId: string;
  accountId: string;
  /** Уникальный id каталога на прогон: справочник общий, чужие записи не трогаются. */
  coinId: (name: string) => string;
  /** Настоящий id каталога (например, стейблкоин из зашитого списка): убирается, только если его не было. */
  sharedCoinId: (id: string) => Promise<string>;
  get: (path: string) => request.Test;
  post: (path: string, body: object) => request.Test;
  patch: (path: string, body: object) => request.Test;
  put: (path: string, body: object) => request.Test;
  delete: (path: string) => request.Test;
  /** Запрос без токена — как `<img>` за иконкой. */
  anonymousGet: (path: string) => request.Test;
  closeAndCleanup: () => Promise<void>;
}

export function coin(id: string, symbol: string, name = symbol): CryptoCatalogCoin {
  return { id, symbol, name, imageUrl: `https://coin-images.coingecko.com/${id}/large.png` };
}

export function quote(base: CryptoCatalogCoin, usdPrice: number, usdChange24h = 1.5): CryptoQuote {
  return { ...base, usdPrice, usdChange24h };
}

export async function setupCryptoTestContext(): Promise<CryptoTestContext> {
  const catalog = new FakeCryptoCatalog();
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CRYPTO_CATALOG_PROVIDER)
    .useValue(catalog)
    .compile();

  const app = moduleFixture.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  await app.init();

  const dataSource = app.get(DataSource);
  const userId = randomUUID();
  const token = app.get(JwtService, { strict: false }).sign({ sub: userId });
  const run = randomUUID().slice(0, 8);
  const usedCoinIds = new Set<string>();

  await dataSource.getRepository(ProfileOrmEntity).insert({
    id: userId,
    email: `crypto-test-${userId}@test.local`,
    name: 'Crypto Test User',
  });
  const accountId = randomUUID();
  await dataSource.getRepository(AccountOrmEntity).insert({
    id: accountId,
    userId,
    name: 'Binance',
    balance: 0,
    currency: 'UZS',
    icon: 'wallet',
    color: '#000000',
    type: 'basic',
    order: 0,
  } as Partial<AccountOrmEntity>);

  const server = app.getHttpServer() as App;
  return {
    app,
    dataSource,
    catalog,
    userId,
    accountId,
    coinId: (name) => {
      const id = `e2e-${run}-${name}`;
      usedCoinIds.add(id);
      return id;
    },
    sharedCoinId: async (id) => {
      const rows: unknown[] = await dataSource.query(
        'SELECT 1 FROM crypto_currencies WHERE catalog_id = $1',
        [id],
      );
      if (rows.length === 0) usedCoinIds.add(id);
      return id;
    },
    get: (path) => request(server).get(`/api${path}`).set('Authorization', `Bearer ${token}`),
    post: (path, body) =>
      request(server).post(`/api${path}`).set('Authorization', `Bearer ${token}`).send(body),
    patch: (path, body) =>
      request(server).patch(`/api${path}`).set('Authorization', `Bearer ${token}`).send(body),
    put: (path, body) =>
      request(server).put(`/api${path}`).set('Authorization', `Bearer ${token}`).send(body),
    delete: (path) => request(server).delete(`/api${path}`).set('Authorization', `Bearer ${token}`),
    anonymousGet: (path) => request(server).get(`/api${path}`),
    closeAndCleanup: async () => {
      await dataSource.getRepository(TransactionOrmEntity).delete({ userId });
      await dataSource.getRepository(DebtOrmEntity).delete({ userId });
      await dataSource.query('DELETE FROM budgets WHERE user_id = $1', [userId]);
      await dataSource.query(
        'DELETE FROM account_balances WHERE account_id IN (SELECT id FROM accounts WHERE user_id = $1)',
        [userId],
      );
      await dataSource.getRepository(AccountOrmEntity).delete({ userId });
      await dataSource.getRepository(ProfileOrmEntity).delete({ id: userId });
      for (const id of usedCoinIds) {
        await dataSource.query('DELETE FROM crypto_currencies WHERE catalog_id = $1', [id]);
        await dataSource.query('DELETE FROM exchange_rates WHERE base_currency = $1', [
          cryptoKeyFromCatalogId(id),
        ]);
      }
      await app.close();
    },
  };
}

/** Криптовалюта в справочнике по id этого прогона; с ценой — сразу с курсом к USD. Возвращает ключ. */
export async function addCryptoCurrency(
  ctx: CryptoTestContext,
  name: string,
  usdPrice?: number,
): Promise<string> {
  const c = coin(ctx.coinId(name), name);
  if (usdPrice !== undefined) {
    ctx.catalog.quotes.set(c.id, quote(c, usdPrice));
  } else {
    // Без курса валюту выбирают из выдачи поиска, когда источник курсов недоступен.
    ctx.catalog.searchResults.set(name, [c]);
    await ctx.get(`/crypto/catalog/search?q=${name}`);
    ctx.catalog.unavailable = true;
  }
  const res = await ctx.post('/crypto/currencies', { id: c.id });
  ctx.catalog.unavailable = false;
  if (res.status !== 201) throw new Error(`Криптовалюта ${name} не добавилась: ${res.status}`);
  return (res.body as { code: string }).code;
}

/** Настоящий стейблкоин из зашитого списка (`tether`, `usd-coin`). Возвращает ключ. */
export async function addStablecoinCurrency(ctx: CryptoTestContext, id: string): Promise<string> {
  const c = coin(await ctx.sharedCoinId(id), id);
  ctx.catalog.quotes.set(c.id, quote(c, STABLECOIN_TEST_RATE));
  const res = await ctx.post('/crypto/currencies', { id: c.id });
  // Без котировки синк курсов в тесте не перепишет общую запись справочника данными подделки.
  ctx.catalog.quotes.delete(c.id);
  if (res.status !== 201) throw new Error(`Стейблкоин ${id} не добавился: ${res.status}`);
  const { code } = res.body as { code: string };
  // Уже выбранный стейблкоин приходит с курсом из общей базы: свой курс — только в кэш приложения.
  ctx.app
    .get<IExchangeRateCache>(EXCHANGE_RATE_CACHE)
    .set(ExchangeRate.create(code, 'USD', STABLECOIN_TEST_RATE));
  return code;
}

/** Новый курс приходит так же, как по расписанию: пакетным запросом по валютам на балансах. */
export async function setCryptoRate(
  ctx: CryptoTestContext,
  code: string,
  usdPrice: number,
): Promise<void> {
  const id = code.slice('CG:'.length).toLowerCase();
  ctx.catalog.quotes.set(id, quote(coin(id, id), usdPrice));
  await ctx.app.get(CryptoRateSyncScheduler).handleCron();
}
