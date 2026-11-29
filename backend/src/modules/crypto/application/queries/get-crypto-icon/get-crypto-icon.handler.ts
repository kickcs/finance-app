import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { GetCryptoIconQuery } from './get-crypto-icon.query';
import {
  CRYPTO_CATALOG_PROVIDER,
  CryptoImage,
  ICryptoCatalogProvider,
} from '../../../domain/crypto-catalog.provider';
import {
  CRYPTO_CURRENCY_REPOSITORY,
  ICryptoCurrencyRepository,
} from '../../../domain/repositories/crypto-currency.repository.interface';
import { CryptoCatalogService } from '../../services/crypto-catalog.service';
import { BoundedCache } from '../../services/bounded-cache';
import { OutboundGate } from '../../services/outbound-gate';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Одновременно — целая страница выдачи поиска (20 монет), за минуту — пять таких страниц. */
const MAX_CONCURRENT_FETCHES = 20;
const MAX_FETCHES_PER_MINUTE = 100;
const UNAVAILABLE_MESSAGE = 'Иконка сейчас недоступна';

/**
 * Иконка по id каталога. Адрес картинки берётся только из справочника или из выдачи поиска,
 * а не от клиента: прокси не превращается в открытый. Эндпоинт публичный, поэтому промахи кэша
 * ходят в источник под пределом — иначе перебор id разгонял бы запросы к CoinGecko.
 */
@QueryHandler(GetCryptoIconQuery)
export class GetCryptoIconHandler implements IQueryHandler<GetCryptoIconQuery> {
  private readonly icons = new BoundedCache<string, CryptoImage>(300, 7 * DAY_MS);
  private readonly upstream = new OutboundGate(
    MAX_CONCURRENT_FETCHES,
    MAX_FETCHES_PER_MINUTE,
    60_000,
  );

  constructor(
    @Inject(CRYPTO_CATALOG_PROVIDER)
    private readonly provider: ICryptoCatalogProvider,
    @Inject(CRYPTO_CURRENCY_REPOSITORY)
    private readonly repository: ICryptoCurrencyRepository,
    private readonly catalog: CryptoCatalogService,
  ) {}

  async execute({ catalogId }: GetCryptoIconQuery): Promise<CryptoImage> {
    const cached = this.icons.get(catalogId);
    if (cached) return cached;

    const imageUrl = await this.findImageUrl(catalogId);
    if (!imageUrl) throw new NotFoundException('Иконка не найдена');

    const release = this.upstream.tryAcquire();
    if (!release) throw new ServiceUnavailableException(UNAVAILABLE_MESSAGE);
    let image: CryptoImage;
    try {
      image = await this.provider.fetchImage(imageUrl);
    } catch {
      throw new ServiceUnavailableException(UNAVAILABLE_MESSAGE);
    } finally {
      release();
    }
    this.icons.set(catalogId, image);
    return image;
  }

  private async findImageUrl(catalogId: string): Promise<string | null> {
    const known = await this.repository.findById(catalogId);
    return known?.imageUrl ?? this.catalog.findSeenCoin(catalogId)?.imageUrl ?? null;
  }
}
