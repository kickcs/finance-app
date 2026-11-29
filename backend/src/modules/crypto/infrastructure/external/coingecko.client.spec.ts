import { CoinGeckoClient } from './coingecko.client';
import { CryptoProviderUnavailableError } from '../../domain/crypto-catalog.provider';

/** Адрес первого запроса к источнику. */
function requestedUrl(fetchMock: jest.SpyInstance): URL {
  const calls = fetchMock.mock.calls as unknown[][];
  return new URL(String(calls[0][0]));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const BITCOIN_MARKET = {
  id: 'bitcoin',
  symbol: 'btc',
  name: 'Bitcoin',
  image: 'https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png',
  current_price: 97123.45,
  price_change_percentage_24h: -1.2345,
};

const ETHEREUM_MARKET = {
  id: 'ethereum',
  symbol: 'eth',
  name: 'Ethereum',
  image: 'https://coin-images.coingecko.com/coins/images/279/large/ethereum.png',
  current_price: 3456.78,
  price_change_percentage_24h: 2.5,
};

describe('CoinGeckoClient', () => {
  let fetchMock: jest.SpyInstance;
  let client: CoinGeckoClient;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
    client = new CoinGeckoClient();
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe('fetchQuotes', () => {
    it('одним запросом получает курс к USD и изменение за сутки по всем монетам', async () => {
      fetchMock.mockResolvedValue(jsonResponse([BITCOIN_MARKET, ETHEREUM_MARKET]));

      const quotes = await client.fetchQuotes(['bitcoin', 'ethereum']);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const url = requestedUrl(fetchMock);
      expect(url.searchParams.get('vs_currency')).toBe('usd');
      expect(url.searchParams.get('ids')).toBe('bitcoin,ethereum');
      expect(quotes).toEqual([
        {
          id: 'bitcoin',
          symbol: 'btc',
          name: 'Bitcoin',
          imageUrl: BITCOIN_MARKET.image,
          usdPrice: 97123.45,
          usdChange24h: -1.2345,
        },
        {
          id: 'ethereum',
          symbol: 'eth',
          name: 'Ethereum',
          imageUrl: ETHEREUM_MARKET.image,
          usdPrice: 3456.78,
          usdChange24h: 2.5,
        },
      ]);
    });

    it('без монет в источник не ходит', async () => {
      expect(await client.fetchQuotes([])).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('частичный ответ: монета без курса или с мусором выпадает, остальные остаются', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          BITCOIN_MARKET,
          { ...ETHEREUM_MARKET, current_price: null },
          { id: 'zero-coin', symbol: 'zero', name: 'Zero', image: null, current_price: 0 },
          { symbol: 'noid', current_price: 5 },
          'garbage',
          { ...ETHEREUM_MARKET, id: 'no-change', price_change_percentage_24h: null },
        ]),
      );

      const quotes = await client.fetchQuotes(['bitcoin', 'ethereum', 'zero-coin', 'no-change']);

      expect(quotes.map((q) => q.id)).toEqual(['bitcoin', 'no-change']);
      expect(quotes[1].usdChange24h).toBeNull();
    });

    it('недоступность: ошибка сети', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(client.fetchQuotes(['bitcoin'])).rejects.toBeInstanceOf(
        CryptoProviderUnavailableError,
      );
    });

    it('недоступность: лимит запросов', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ status: { error_code: 429 } }, 429));

      await expect(client.fetchQuotes(['bitcoin'])).rejects.toBeInstanceOf(
        CryptoProviderUnavailableError,
      );
    });

    it('недоступность: ответ не того вида', async () => {
      fetchMock.mockResolvedValue(new Response('<html>maintenance</html>', { status: 200 }));

      await expect(client.fetchQuotes(['bitcoin'])).rejects.toBeInstanceOf(
        CryptoProviderUnavailableError,
      );
    });
  });

  describe('search', () => {
    it('возвращает id, тикер, название и иконку; одинаковые тикеры различаются по id', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          coins: [
            {
              id: 'the-open-network',
              name: 'Toncoin',
              symbol: 'TON',
              thumb: 'https://coin-images.coingecko.com/coins/images/17980/thumb/ton.png',
              large: 'https://coin-images.coingecko.com/coins/images/17980/large/ton.png',
            },
            { id: 'tontoken', name: 'TON Token', symbol: 'TON', thumb: null, large: null },
            { name: 'Без id', symbol: 'X' },
          ],
          exchanges: [],
        }),
      );

      const coins = await client.search('ton');

      const url = requestedUrl(fetchMock);
      expect(url.pathname.endsWith('/search')).toBe(true);
      expect(url.searchParams.get('query')).toBe('ton');
      expect(coins).toEqual([
        {
          id: 'the-open-network',
          symbol: 'TON',
          name: 'Toncoin',
          imageUrl: 'https://coin-images.coingecko.com/coins/images/17980/large/ton.png',
        },
        { id: 'tontoken', symbol: 'TON', name: 'TON Token', imageUrl: null },
      ]);
    });

    it('недоступность поиска', async () => {
      fetchMock.mockResolvedValue(new Response('busy', { status: 503 }));

      await expect(client.search('btc')).rejects.toBeInstanceOf(CryptoProviderUnavailableError);
    });
  });

  describe('fetchImage', () => {
    it('отдаёт картинку с её типом', async () => {
      fetchMock.mockResolvedValue(
        new Response(Buffer.from([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } }),
      );

      const image = await client.fetchImage(BITCOIN_MARKET.image);

      expect(image.contentType).toBe('image/png');
      expect([...image.body]).toEqual([1, 2, 3]);
    });

    it('чужой адрес не запрашивает: прокси не открытый', async () => {
      await expect(client.fetchImage('https://evil.example/x.png')).rejects.toThrow();
      await expect(client.fetchImage('http://coin-images.coingecko.com/a.png')).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('не картинка — ошибка', async () => {
      fetchMock.mockResolvedValue(
        new Response('<html/>', { headers: { 'Content-Type': 'text/html' } }),
      );

      await expect(client.fetchImage(BITCOIN_MARKET.image)).rejects.toBeInstanceOf(
        CryptoProviderUnavailableError,
      );
    });
  });
});
