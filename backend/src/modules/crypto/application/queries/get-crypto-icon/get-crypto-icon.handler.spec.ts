import { ServiceUnavailableException } from '@nestjs/common';
import { GetCryptoIconHandler } from './get-crypto-icon.handler';
import { GetCryptoIconQuery } from './get-crypto-icon.query';
import type { CryptoImage, ICryptoCatalogProvider } from '../../../domain/crypto-catalog.provider';
import type { ICryptoCurrencyRepository } from '../../../domain/repositories/crypto-currency.repository.interface';
import { CryptoCatalogService } from '../../services/crypto-catalog.service';

const IMAGE: CryptoImage = { body: Buffer.from('png'), contentType: 'image/png' };

/** Источник, ответы которого тест отпускает сам. */
class HeldImages {
  readonly calls: string[] = [];
  private readonly pending: Array<() => void> = [];
  hold = false;

  fetchImage = (url: string): Promise<CryptoImage> => {
    this.calls.push(url);
    if (!this.hold) return Promise.resolve(IMAGE);
    return new Promise((resolve) => {
      this.pending.push(() => {
        resolve(IMAGE);
      });
    });
  };

  releaseAll(): void {
    for (const release of this.pending.splice(0)) release();
  }
}

function setup() {
  const images = new HeldImages();
  const provider = { fetchImage: images.fetchImage } as unknown as ICryptoCatalogProvider;
  const repository = {
    findById: (catalogId: string) =>
      Promise.resolve({
        catalogId,
        imageUrl: `https://coin-images.coingecko.com/${catalogId}.png`,
      }),
  } as unknown as ICryptoCurrencyRepository;
  const handler = new GetCryptoIconHandler(
    provider,
    repository,
    new CryptoCatalogService(provider),
  );
  const icon = (id: string) => handler.execute(new GetCryptoIconQuery(id));
  return { images, icon };
}

describe('GetCryptoIconHandler — запросы к источнику при промахе кэша', () => {
  afterEach(() => jest.useRealTimers());

  it('одновременно не больше 20: следующий получает 503 и не оседает в кэше', async () => {
    const { images, icon } = setup();
    images.hold = true;
    const inFlight = Array.from({ length: 20 }, (_, i) => icon(`coin-${i}`));

    await expect(icon('coin-20')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(images.calls).toHaveLength(20);

    images.releaseAll();
    await Promise.all(inFlight);
    images.hold = false;
    await expect(icon('coin-20')).resolves.toEqual(IMAGE);
  });

  it('не больше 100 за минуту: дальше 503 до конца окна, иконки из кэша отдаются', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-29T12:00:00Z') });
    const { images, icon } = setup();
    for (let i = 0; i < 100; i++) await icon(`coin-${i}`);

    await expect(icon('coin-100')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(icon('coin-0')).resolves.toEqual(IMAGE);
    expect(images.calls).toHaveLength(100);

    jest.advanceTimersByTime(60_000);
    await expect(icon('coin-100')).resolves.toEqual(IMAGE);
  });
});
