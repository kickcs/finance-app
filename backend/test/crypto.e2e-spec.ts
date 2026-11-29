import {
  coin,
  quote,
  setupCryptoTestContext,
  type CryptoTestContext,
} from './helpers/crypto-test-db';
import { CryptoRateSyncScheduler } from '../src/modules/crypto/application/services/crypto-rate-sync.scheduler';

interface CatalogCoinBody {
  id: string;
  code: string;
  symbol: string;
  name: string;
  iconUrl: string;
}

interface CryptoCurrencyBody extends CatalogCoinBody {
  isStablecoin: boolean;
  usdRate: number | null;
  usdChange24h: number | null;
  rateUpdatedAt: string | null;
}

interface BalanceRow {
  currency: string;
  balance: number;
}

describe('Криптовалюта: каталог, справочник, курсы', () => {
  let ctx: CryptoTestContext;

  beforeEach(async () => {
    ctx = await setupCryptoTestContext();
  });

  afterEach(async () => {
    await ctx.closeAndCleanup();
  });

  const addCurrency = async (id: string): Promise<CryptoCurrencyBody> => {
    const res = await ctx.post('/crypto/currencies', { id });
    expect(res.status).toBe(201);
    return res.body as CryptoCurrencyBody;
  };

  const listCurrencies = async (): Promise<CryptoCurrencyBody[]> => {
    const res = await ctx.get('/crypto/currencies');
    expect(res.status).toBe(200);
    return res.body as CryptoCurrencyBody[];
  };

  const findCurrency = async (id: string): Promise<CryptoCurrencyBody | undefined> =>
    (await listCurrencies()).find((c) => c.id === id);

  const upsertBalance = async (currency: string, balance: number) => {
    const res = await ctx.post('/account-balances/upsert', {
      accountId: ctx.accountId,
      currency,
      balance,
    });
    expect(res.status).toBe(201);
  };

  const syncRates = () => ctx.app.get(CryptoRateSyncScheduler).handleCron();

  describe('поиск по каталогу', () => {
    it('возвращает id, тикер, название и иконку; одинаковые тикеры различаются по id', async () => {
      const ton = ctx.coinId('the-open-network');
      const fakeTon = ctx.coinId('tontoken');
      ctx.catalog.searchResults.set('ton', [
        coin(ton, 'ton', 'Toncoin'),
        coin(fakeTon, 'ton', 'TON Token'),
      ]);

      const res = await ctx.get('/crypto/catalog/search?q=TON');

      expect(res.status).toBe(200);
      const found = res.body as CatalogCoinBody[];
      expect(found).toEqual([
        {
          id: ton,
          code: `CG:${ton.toUpperCase()}`,
          symbol: 'TON',
          name: 'Toncoin',
          iconUrl: `/crypto/icons/${ton}`,
        },
        {
          id: fakeTon,
          code: `CG:${fakeTon.toUpperCase()}`,
          symbol: 'TON',
          name: 'TON Token',
          iconUrl: `/crypto/icons/${fakeTon}`,
        },
      ]);
    });

    it('повторный поиск берётся из кэша, а не из каталога', async () => {
      ctx.catalog.searchResults.set('btc', [coin(ctx.coinId('bitcoin'), 'btc', 'Bitcoin')]);

      await ctx.get('/crypto/catalog/search?q=btc');
      await ctx.get('/crypto/catalog/search?q=%20BTC%20');

      expect(ctx.catalog.searchCalls).toEqual(['btc']);
    });

    it('недоступный каталог — 503 с понятным текстом', async () => {
      ctx.catalog.unavailable = true;

      const res = await ctx.get('/crypto/catalog/search?q=eth');

      expect(res.status).toBe(503);
      expect((res.body as { message: string }).message).toMatch(/недоступен/);
    });
  });

  describe('справочник выбранных криптовалют', () => {
    it('выбранная валюта получает ключ из id каталога, курс к USD и время курса', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc', 'Bitcoin');
      ctx.catalog.quotes.set(btc.id, quote(btc, 97_123.45, -1.25));

      const added = await addCurrency(btc.id);

      expect(added).toMatchObject({
        id: btc.id,
        code: `CG:${btc.id.toUpperCase()}`,
        symbol: 'BTC',
        name: 'Bitcoin',
        iconUrl: `/crypto/icons/${btc.id}`,
        isStablecoin: false,
        usdRate: 97_123.45,
        usdChange24h: -1.25,
      });
      expect(added.rateUpdatedAt).not.toBeNull();
      expect(await findCurrency(btc.id)).toMatchObject({ usdRate: 97_123.45 });
    });

    it('стейблкоин отмечается по зашитому списку id', async () => {
      const usdt = coin(await ctx.sharedCoinId('tether'), 'usdt', 'Tether');
      ctx.catalog.quotes.set(usdt.id, quote(usdt, 0.9998));

      expect((await addCurrency(usdt.id)).isStablecoin).toBe(true);
    });

    it('валюту из выдачи поиска можно выбрать и без курса: каталог курсов недоступен', async () => {
      const pepe = coin(ctx.coinId('pepe'), 'pepe', 'Pepe');
      ctx.catalog.searchResults.set('pepe', [pepe]);
      await ctx.get('/crypto/catalog/search?q=pepe');
      ctx.catalog.unavailable = true;

      const added = await addCurrency(pepe.id);

      expect(added).toMatchObject({ id: pepe.id, symbol: 'PEPE', usdRate: null });
    });

    it('неизвестная каталогу валюта не добавляется', async () => {
      const res = await ctx.post('/crypto/currencies', { id: ctx.coinId('nonexistent') });

      expect(res.status).toBe(404);
    });

    it('id не в формате каталога отклоняется', async () => {
      const res = await ctx.post('/crypto/currencies', { id: 'USD' });

      expect(res.status).toBe(400);
    });
  });

  describe('баланс в криптовалюте на счёте', () => {
    it('на одном счёте лежат фиат и несколько криптовалют, количество с 8 знаками', async () => {
      for (const [name, price] of [
        ['bitcoin', 90_000],
        ['ethereum', 3_000],
      ] as const) {
        const c = coin(ctx.coinId(name), name);
        ctx.catalog.quotes.set(c.id, quote(c, price));
      }
      const btc = await addCurrency(ctx.coinId('bitcoin'));
      const eth = await addCurrency(ctx.coinId('ethereum'));

      await upsertBalance('UZS', 1_000_000);
      await upsertBalance(btc.code, 0.12345678);
      await upsertBalance(eth.code, 1.5);

      const res = await ctx.get(`/account-balances/by-account/${ctx.accountId}`);
      const balances = (res.body as BalanceRow[]).map(({ currency, balance }) => ({
        currency,
        balance,
      }));
      expect(balances).toEqual(
        expect.arrayContaining([
          { currency: 'UZS', balance: 1_000_000 },
          { currency: btc.code, balance: 0.12345678 },
          { currency: eth.code, balance: 1.5 },
        ]),
      );
    });
  });

  describe('курсы', () => {
    it('одним вызовом обновляет курсы всех криптовалют на балансах и пишет их в кэш курсов', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      const eth = coin(ctx.coinId('ethereum'), 'eth');
      const unused = coin(ctx.coinId('unused'), 'unu');
      ctx.catalog.searchResults.set('all', [btc, eth, unused]);
      await ctx.get('/crypto/catalog/search?q=all');
      ctx.catalog.unavailable = true;
      for (const c of [btc, eth, unused]) await addCurrency(c.id);
      await upsertBalance(`CG:${btc.id.toUpperCase()}`, 0.5);
      await upsertBalance(`CG:${eth.id.toUpperCase()}`, 2);
      ctx.catalog.unavailable = false;
      ctx.catalog.quotes.set(btc.id, quote(btc, 100_000, 3));
      ctx.catalog.quotes.set(eth.id, quote(eth, 4_000, -2));
      ctx.catalog.quoteCalls.length = 0;

      await syncRates();

      // На общей базе на балансах бывают и чужие криптовалюты: сверяем только свои.
      const runPrefix = btc.id.replace(/bitcoin$/, '');
      const ours = ctx.catalog.quoteCalls.map((ids) =>
        ids.filter((id) => id.startsWith(runPrefix)),
      );
      expect(ours).toEqual([[btc.id, eth.id].sort()]);
      expect(await findCurrency(btc.id)).toMatchObject({ usdRate: 100_000, usdChange24h: 3 });
      expect(await findCurrency(eth.id)).toMatchObject({ usdRate: 4_000, usdChange24h: -2 });
      expect(await findCurrency(unused.id)).toMatchObject({ usdRate: null });

      const converted = await ctx.get(
        `/exchange-rates/convert?amount=0.5&from=CG:${btc.id.toUpperCase()}&to=USD`,
      );
      expect(converted.status).toBe(200);
      expect((converted.body as { convertedAmount: number }).convertedAmount).toBe(50_000);
    });

    it('курс дешёвой монеты не обнуляется: хранится точнее 8 знаков', async () => {
      const shib = coin(ctx.coinId('shiba'), 'shib');
      ctx.catalog.quotes.set(shib.id, quote(shib, 0.0000000123456));

      await addCurrency(shib.id);

      expect((await findCurrency(shib.id))?.usdRate).toBeCloseTo(0.0000000123456, 15);
    });

    it('при недоступном источнике остаётся последний курс с его временем', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      ctx.catalog.quotes.set(btc.id, quote(btc, 90_000));
      await addCurrency(btc.id);
      await upsertBalance(`CG:${btc.id.toUpperCase()}`, 1);
      const before = await findCurrency(btc.id);
      ctx.catalog.unavailable = true;

      await syncRates();

      const after = await findCurrency(btc.id);
      expect(after?.usdRate).toBe(90_000);
      expect(after?.rateUpdatedAt).toBe(before?.rateUpdatedAt);
    });

    it('частичный ответ: валюта без курса сохраняет прежний, остальные обновляются', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      const eth = coin(ctx.coinId('ethereum'), 'eth');
      ctx.catalog.quotes.set(btc.id, quote(btc, 90_000));
      ctx.catalog.quotes.set(eth.id, quote(eth, 3_000));
      await addCurrency(btc.id);
      await addCurrency(eth.id);
      await upsertBalance(`CG:${btc.id.toUpperCase()}`, 1);
      await upsertBalance(`CG:${eth.id.toUpperCase()}`, 1);
      const ethBefore = await findCurrency(eth.id);
      ctx.catalog.quotes.set(btc.id, quote(btc, 95_000));
      ctx.catalog.quotes.delete(eth.id);

      await syncRates();

      expect((await findCurrency(btc.id))?.usdRate).toBe(95_000);
      const ethAfter = await findCurrency(eth.id);
      expect(ethAfter?.usdRate).toBe(3_000);
      expect(ethAfter?.rateUpdatedAt).toBe(ethBefore?.rateUpdatedAt);
    });
  });

  describe('иконки', () => {
    it('отдаются через бэкенд без токена и кэшируются', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      ctx.catalog.quotes.set(btc.id, quote(btc, 90_000));
      await addCurrency(btc.id);

      const first = await ctx.anonymousGet(`/crypto/icons/${btc.id}`);
      const second = await ctx.anonymousGet(`/crypto/icons/${btc.id}`);

      expect(first.status).toBe(200);
      expect(first.headers['content-type']).toBe('image/png');
      expect(first.headers['cache-control']).toMatch(/public/);
      expect(second.status).toBe(200);
      expect(ctx.catalog.imageCalls).toEqual([btc.imageUrl]);
    });

    it('иконка монеты из выдачи поиска доступна ещё до выбора', async () => {
      const eth = coin(ctx.coinId('ethereum'), 'eth');
      ctx.catalog.searchResults.set('eth', [eth]);
      await ctx.get('/crypto/catalog/search?q=eth');

      expect((await ctx.anonymousGet(`/crypto/icons/${eth.id}`)).status).toBe(200);
    });

    it('у иконок свой предел частоты, щедрее общего: 300 в минуту, дальше 429', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      ctx.catalog.quotes.set(btc.id, quote(btc, 90_000));
      await addCurrency(btc.id);

      const statuses: number[] = [];
      for (let i = 0; i < 301; i++) {
        statuses.push((await ctx.anonymousGet(`/crypto/icons/${btc.id}`)).status);
      }

      expect(statuses.slice(0, 300).every((status) => status === 200)).toBe(true);
      expect(statuses[300]).toBe(429);
    });

    it('неизвестная монета — 404, и браузер его не запоминает', async () => {
      const res = await ctx.anonymousGet(`/crypto/icons/${ctx.coinId('unknown')}`);

      expect(res.status).toBe(404);
      expect(res.headers['cache-control'] ?? '').not.toMatch(/max-age|immutable/);
    });

    it('сбой источника — 503 без долгого кэша: иконка подтянется при следующем показе', async () => {
      const eth = coin(ctx.coinId('ethereum'), 'eth');
      ctx.catalog.searchResults.set('eth', [eth]);
      await ctx.get('/crypto/catalog/search?q=eth');
      ctx.catalog.unavailable = true;

      const failed = await ctx.anonymousGet(`/crypto/icons/${eth.id}`);
      ctx.catalog.unavailable = false;
      const retried = await ctx.anonymousGet(`/crypto/icons/${eth.id}`);

      expect(failed.status).toBe(503);
      expect(failed.headers['cache-control'] ?? '').not.toMatch(/max-age|immutable/);
      expect(retried.status).toBe(200);
    });
  });

  describe('долги', () => {
    it('долг в криптовалюте не создаётся', async () => {
      const btc = coin(ctx.coinId('bitcoin'), 'btc');
      ctx.catalog.quotes.set(btc.id, quote(btc, 90_000));
      const { code } = await addCurrency(btc.id);

      const res = await ctx.post('/debts', {
        name: 'Долг Другу',
        totalAmount: 0.01,
        remainingAmount: 0.01,
        debtType: 'given',
        personName: 'Друг',
        currency: code,
      });

      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toMatch(/криптовалют/);
      const debts = await ctx.get('/debts');
      expect(JSON.stringify(debts.body)).not.toContain(code);
    });
  });
});
