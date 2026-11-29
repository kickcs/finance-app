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

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Иконка по id каталога. Адрес картинки берётся только из справочника или из выдачи поиска,
 * а не от клиента: прокси не превращается в открытый.
 */
@QueryHandler(GetCryptoIconQuery)
export class GetCryptoIconHandler implements IQueryHandler<GetCryptoIconQuery> {
  private readonly icons = new BoundedCache<string, CryptoImage>(300, 7 * DAY_MS);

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

    let image: CryptoImage;
    try {
      image = await this.provider.fetchImage(imageUrl);
    } catch {
      throw new ServiceUnavailableException('Иконка сейчас недоступна');
    }
    this.icons.set(catalogId, image);
    return image;
  }

  private async findImageUrl(catalogId: string): Promise<string | null> {
    const known = await this.repository.findById(catalogId);
    return known?.imageUrl ?? this.catalog.findSeenCoin(catalogId)?.imageUrl ?? null;
  }
}
