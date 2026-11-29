import { Injectable } from '@nestjs/common';
import {
  CryptoCatalogCoin,
  CryptoImage,
  CryptoProviderUnavailableError,
  CryptoQuote,
  ICryptoCatalogProvider,
} from '../../domain/crypto-catalog.provider';

const API_BASE = 'https://api.coingecko.com/api/v3';
const REQUEST_TIMEOUT_MS = 10_000;
/** Предел страницы у запроса рынков: больше id за раз он не вернёт. */
const QUOTES_PAGE_SIZE = 250;
const SEARCH_LIMIT = 20;
const MAX_IMAGE_BYTES = 512 * 1024;
/** Картинки берутся только с CDN каталога, иначе прокси иконок стал бы открытым. */
const IMAGE_HOST = /(^|\.)coingecko\.com$/;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class CoinGeckoClient implements ICryptoCatalogProvider {
  async search(query: string): Promise<CryptoCatalogCoin[]> {
    const body = await this.getJson('/search', { query });
    const coins = isObject(body) && Array.isArray(body.coins) ? body.coins : null;
    if (!coins) throw new CryptoProviderUnavailableError('Unexpected search response');

    const result: CryptoCatalogCoin[] = [];
    for (const raw of coins) {
      const coin = this.toCoin(raw, raw && isObject(raw) ? (raw.large ?? raw.thumb) : null);
      if (coin) result.push(coin);
      if (result.length === SEARCH_LIMIT) break;
    }
    return result;
  }

  async fetchQuotes(ids: string[]): Promise<CryptoQuote[]> {
    const quotes: CryptoQuote[] = [];
    for (let i = 0; i < ids.length; i += QUOTES_PAGE_SIZE) {
      const page = ids.slice(i, i + QUOTES_PAGE_SIZE);
      const body = await this.getJson('/coins/markets', {
        vs_currency: 'usd',
        ids: page.join(','),
        per_page: String(QUOTES_PAGE_SIZE),
        page: '1',
      });
      if (!Array.isArray(body))
        throw new CryptoProviderUnavailableError('Unexpected markets response');

      for (const raw of body) {
        const quote = this.toQuote(raw);
        if (quote) quotes.push(quote);
      }
    }
    return quotes;
  }

  async fetchImage(url: string): Promise<CryptoImage> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !IMAGE_HOST.test(parsed.hostname)) {
      throw new Error(`Image host is not allowed: ${parsed.hostname}`);
    }

    const response = await this.request(parsed);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.startsWith('image/')) {
      throw new CryptoProviderUnavailableError(`Not an image: ${contentType}`);
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_IMAGE_BYTES) {
      throw new CryptoProviderUnavailableError(`Image is too large: ${body.length} bytes`);
    }
    return { body, contentType };
  }

  private toCoin(raw: unknown, image: unknown): CryptoCatalogCoin | null {
    if (!isObject(raw)) return null;
    const id = asString(raw.id);
    const symbol = asString(raw.symbol);
    const name = asString(raw.name);
    if (!id || !symbol || !name) return null;
    return { id, symbol, name, imageUrl: asString(image) };
  }

  private toQuote(raw: unknown): CryptoQuote | null {
    if (!isObject(raw)) return null;
    const coin = this.toCoin(raw, raw.image);
    const usdPrice = asFiniteNumber(raw.current_price);
    if (!coin || usdPrice === null || usdPrice <= 0) return null;
    return { ...coin, usdPrice, usdChange24h: asFiniteNumber(raw.price_change_percentage_24h) };
  }

  private async getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${API_BASE}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

    const response = await this.request(url);
    try {
      return await response.json();
    } catch (error) {
      throw new CryptoProviderUnavailableError(`Invalid JSON: ${errorMessage(error)}`);
    }
  }

  private async request(url: URL): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url.toString(), {
        headers: { Accept: 'application/json, image/*' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new CryptoProviderUnavailableError(`Request failed: ${errorMessage(error)}`);
    }
    if (!response.ok) {
      throw new CryptoProviderUnavailableError(`HTTP ${response.status}`);
    }
    return response;
  }
}
