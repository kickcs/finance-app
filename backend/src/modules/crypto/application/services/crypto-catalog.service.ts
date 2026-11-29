import { Inject, Injectable } from '@nestjs/common';
import {
  CRYPTO_CATALOG_PROVIDER,
  CryptoCatalogCoin,
  ICryptoCatalogProvider,
} from '../../domain/crypto-catalog.provider';
import { BoundedCache } from './bounded-cache';

const HOUR_MS = 60 * 60 * 1000;

/** Поиск по каталогу с кэшем: без ключа источник ограничивает частоту запросов. */
@Injectable()
export class CryptoCatalogService {
  private readonly searches = new BoundedCache<string, CryptoCatalogCoin[]>(500, HOUR_MS);
  /** Монеты из выдачи поиска: по ним регистрируется выбор и отдаются иконки ещё до справочника. */
  private readonly seenCoins = new BoundedCache<string, CryptoCatalogCoin>(2000, 24 * HOUR_MS);

  constructor(
    @Inject(CRYPTO_CATALOG_PROVIDER)
    private readonly provider: ICryptoCatalogProvider,
  ) {}

  async search(query: string): Promise<CryptoCatalogCoin[]> {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];

    const cached = this.searches.get(normalized);
    if (cached) return cached;

    const coins = await this.provider.search(normalized);
    this.searches.set(normalized, coins);
    for (const coin of coins) this.seenCoins.set(coin.id, coin);
    return coins;
  }

  findSeenCoin(catalogId: string): CryptoCatalogCoin | null {
    return this.seenCoins.get(catalogId) ?? null;
  }
}
