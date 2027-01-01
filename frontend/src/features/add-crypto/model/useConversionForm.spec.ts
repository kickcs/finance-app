import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { ref } from 'vue';
import { mountComposable } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { cryptoCurrencyResponse } from '@/test/fixtures/crypto';
import type { AccountWithBalances } from '@/entities/account';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import { useConversionForm, type ConversionFormOptions } from './useConversionForm';

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }));
vi.mock('@/shared/lib/composables/useToast', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => ({ toast: toastSpy }),
}));

type Body = Record<string, unknown>;

function binance(balances: Record<string, number>): AccountWithBalances {
  return {
    id: 'acc-bn',
    name: 'Binance',
    balances: Object.entries(balances).map(([currency, balance]) => ({
      id: `acc-bn-${currency}`,
      account_id: 'acc-bn',
      currency,
      balance,
      created_at: '',
    })),
  } as AccountWithBalances;
}

const eth: CryptoCatalogCoin = {
  id: 'ethereum',
  code: 'CG:ETHEREUM',
  symbol: 'ETH',
  name: 'ETH',
  icon_url: '/crypto/icons/ethereum',
};

/** Сервер с журналом записанных операций; `failCreate` — сколько первых запросов упадёт. */
function serve(options: { failCreate?: number; delayCreate?: boolean } = {}) {
  const created: Body[] = [];
  let { failCreate = 0 } = options;
  server.use(
    http.get('*/api/crypto/currencies', () =>
      HttpResponse.json([
        cryptoCurrencyResponse('CG:TETHER', 'USDT', 1),
        cryptoCurrencyResponse('CG:BITCOIN', 'BTC', 100_000),
        cryptoCurrencyResponse('CG:ETHEREUM', 'ETH', 4_000),
      ]),
    ),
    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as Body;
      created.push(body);
      if (options.delayCreate) await new Promise((resolve) => setTimeout(resolve, 20));
      if (failCreate-- > 0) return HttpResponse.json({ message: 'boom' }, { status: 500 });
      return HttpResponse.json({ ...mockTransactionResponse, ...body });
    }),
  );
  return created;
}

let wrapper: ReturnType<typeof mountComposable>['wrapper'] | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  toastSpy.mockReset();
  await flushPromises();
});

async function mountForm(
  balances: Record<string, number> = { 'CG:TETHER': 10_379.7 },
  options: ConversionFormOptions = {},
) {
  const account = ref(binance(balances));
  const mounted = mountComposable(() => useConversionForm(() => 'test-user-1', account, options));
  wrapper = mounted.wrapper;
  const form = mounted.result;
  await vi.waitFor(() => expect(form.gotSuggestions.value.length).toBeGreaterThan(0));
  await flushPromises();
  return { form, account };
}

const nbsp = (text?: string) => text?.replace(/\u00a0/g, ' ');

describe('useConversionForm', () => {
  it('отдают монету счёта, фиат не предлагается; «Получил» — другая монета', async () => {
    serve();
    const { form } = await mountForm({ UZS: 500_000, 'CG:TETHER': 10_379.7 });

    expect(form.gaveOptions.value.map((c) => c.code)).toEqual(['CG:TETHER']);
    expect(form.gaveCode.value).toBe('CG:TETHER');
    expect(nbsp(form.availableLine.value?.text)).toBe('есть 10 379,7 USDT');
    expect(form.gotSuggestions.value.map((c) => c.code)).toEqual(['CG:BITCOIN', 'CG:ETHEREUM']);
    expect(form.gotCoin.value?.code).toBe('CG:BITCOIN');
  });

  it('остаток «есть …» компактный, а точный — в title, как и в списке выбора', async () => {
    serve();
    const { form } = await mountForm({ 'CG:TETHER': 10_379.71234 });

    expect(nbsp(form.availableLine.value?.text)).toBe('есть 10 379,71 USDT');
    expect(nbsp(form.availableLine.value?.title)).toBe('10 379,71234 USDT');
    expect(nbsp(form.gaveDetails.value['CG:TETHER'].title)).toBe('10 379,71234 USDT');
  });

  it('по умолчанию отдают самую дорогую позицию, получают — другую монету счёта', async () => {
    serve();
    const { form } = await mountForm({ 'CG:TETHER': 50, 'CG:ETHEREUM': 1 });

    expect(form.gaveCode.value).toBe('CG:ETHEREUM');
    expect(form.gotSuggestions.value[0].code).toBe('CG:TETHER');
  });

  it('последняя пара задаёт «Отдал» и «Получил», если валюта есть в месте', async () => {
    serve();
    const { form } = await mountForm(
      { 'CG:TETHER': 50, 'CG:BITCOIN': 1 },
      {
        recentPairs: [
          { gave: 'CG:SOLANA', got: 'CG:BITCOIN' },
          { gave: 'CG:TETHER', got: 'CG:ETHEREUM' },
        ],
      },
    );

    // Солану в месте не держат — её пара не предлагается.
    expect(form.pairs.value).toEqual([{ gave: 'CG:TETHER', got: 'CG:ETHEREUM' }]);
    expect(form.gaveCode.value).toBe('CG:TETHER');
    expect(form.gotCoin.value?.code).toBe('CG:ETHEREUM');
  });

  it('стартовая валюта главнее последней пары; повтор пары ставит обе валюты', async () => {
    serve();
    const { form } = await mountForm(
      { 'CG:TETHER': 50, 'CG:BITCOIN': 1 },
      {
        initialGave: 'CG:BITCOIN',
        recentPairs: [{ gave: 'CG:TETHER', got: 'CG:ETHEREUM' }],
      },
    );

    expect(form.gaveCode.value).toBe('CG:BITCOIN');
    form.sent.value = 0.5;
    form.applyPair({ gave: 'CG:TETHER', got: 'CG:ETHEREUM' });
    expect(form.gaveCode.value).toBe('CG:TETHER');
    expect(form.gotCoin.value?.code).toBe('CG:ETHEREUM');
    expect(form.sent.value).toBe(0);
  });

  it('«Получил» подставляется по рынку, пока его не правили руками', async () => {
    serve();
    const { form } = await mountForm();

    form.sent.value = 10_000;
    expect(form.received.value).toBe(0.1);
    expect(form.usdEstimate.value).toBe('≈ $10,000 по сегодняшнему курсу');

    form.received.value = 0.0997;
    form.sent.value = 5_000;
    expect(form.received.value).toBe(0.0997);

    // Другая монета — снова рыночная оценка.
    form.selectGot(eth);
    expect(form.received.value).toBe(1.25);
  });

  it('«Всё» ставит ровно остаток, больше остатка отдать нельзя', async () => {
    serve();
    const { form } = await mountForm();

    form.applyShare(1);
    expect(form.sent.value).toBe(10_379.7);
    expect(form.canSubmit.value).toBe(true);

    form.applyShare(0.25);
    expect(form.sent.value).toBe(2_594.925);

    form.sent.value = 10_380;
    expect(form.canSubmit.value).toBe(false);
    expect(form.seam.value.main.replace(/\u00a0/g, ' ')).toBe('На «Binance» только 10 379,7 USDT');
  });

  it('выбрали отдать то, что стояло в «Получил», — стороны меняются местами', async () => {
    serve();
    const { form } = await mountForm({ 'CG:TETHER': 100, 'CG:BITCOIN': 0.01 });
    expect(form.gaveCode.value).toBe('CG:BITCOIN');
    expect(form.gotCoin.value?.code).toBe('CG:TETHER');
    form.sent.value = 0.005;

    form.selectGave(form.gaveOptions.value.find((c) => c.code === 'CG:TETHER')!);

    expect(form.gaveCode.value).toBe('CG:TETHER');
    expect(form.gotCoin.value?.code).toBe('CG:BITCOIN');
    // Сумма была в другой монете.
    expect(form.sent.value).toBe(0);
  });

  it('одна монета на счёте — она и в выборе «Отдал»', async () => {
    serve();
    const { form } = await mountForm({ 'CG:TETHER': 5 });

    expect(form.gaveOptions.value.map((c) => c.symbol)).toEqual(['USDT']);
    expect(form.gaveCoin.value?.symbol).toBe('USDT');
  });

  it('записывает перевод внутри счёта: тот же счёт, разные монеты, дата — сейчас', async () => {
    const created = serve();
    const { form } = await mountForm();
    form.sent.value = 10_000;
    form.received.value = 0.0997;
    const before = Date.now();

    await expect(form.submit()).resolves.toBe(true);

    expect(created).toEqual([
      expect.objectContaining({
        accountId: 'acc-bn',
        toAccountId: 'acc-bn',
        categoryId: 'transfer',
        type: 'transfer',
        amount: 10_000,
        currency: 'CG:TETHER',
        toAmount: 0.0997,
        toCurrency: 'CG:BITCOIN',
        description: null,
      }),
    ]);
    const date = Date.parse(created[0].date as string);
    expect(date).toBeGreaterThanOrEqual(before - 1000);
    expect(date).toBeLessThanOrEqual(Date.now());
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Обмен записан', variant: 'success' }),
    );
  });

  it('второй тап, пока запись идёт, конвертацию не дублирует', async () => {
    const created = serve({ delayCreate: true });
    const { form } = await mountForm();
    form.sent.value = 100;

    const [first, second] = await Promise.all([form.submit(), form.submit()]);

    expect([first, second]).toEqual([true, false]);
    expect(created).toHaveLength(1);
  });

  it('не записалось — ошибка, повтор идёт с тем же id', async () => {
    const created = serve({ failCreate: 1 });
    const { form } = await mountForm();
    form.sent.value = 100;

    await expect(form.submit()).resolves.toBe(false);
    expect(toastSpy).toHaveBeenLastCalledWith(expect.objectContaining({ variant: 'error' }));

    await expect(form.submit()).resolves.toBe(true);
    expect(created).toHaveLength(2);
    expect(created[1].id).toBe(created[0].id);
    expect(toastSpy).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Обмен записан' }));
  });

  it('ответ потерян до полуночи, повтор после неё: это тот же обмен', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 23, 59) });
    try {
      const ledger = createDebtLedger();
      serve();
      server.use(...ledger.handlers);
      const { form } = await mountForm();
      form.sent.value = 100;
      ledger.dropNext('after');
      await form.submit();
      vi.setSystemTime(new Date(2026, 11, 31, 0, 1));

      await expect(form.submit()).resolves.toBe(true);

      expect(ledger.expenses.size).toBe(1);
      expect(toastSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Обмен записан' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('после конвертации остаток берётся из обновлённого счёта', async () => {
    serve();
    const { form, account } = await mountForm();
    form.applyShare(1);
    account.value = binance({ 'CG:TETHER': 1_000, 'CG:BITCOIN': 0.09 });

    expect(form.available.value).toBe(1_000);
    expect(form.canSubmit.value).toBe(false);
  });
});
