import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { clearLocalStorage, mountComposable } from '@/test/test-utils';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { server } from '@/test/mocks/server';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { balanceResponse, cryptoCurrencyResponse, uzsRatesHandler } from '@/test/fixtures/crypto';
import { getTodayISO } from '@/shared/lib/date';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import { OTHER_PLACE_COLOR } from './places';
import { useAddCryptoForm } from './useAddCryptoForm';

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }));
vi.mock('@/shared/lib/composables/useToast', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => ({ toast: toastSpy }),
}));

type Body = Record<string, unknown>;

function accountResponse(id: string, name: string, balances: ReturnType<typeof balanceResponse>[]) {
  return { ...mockAccountResponse, id, name, balances };
}

const card = accountResponse('acc-1', 'Хамкор', [balanceResponse('acc-1', 'UZS', 2_000_000)]);
const cash = accountResponse('acc-2', 'Наличные', [balanceResponse('acc-2', 'USD', 300)]);

const today = getTodayISO();

function inboxItem(id: string, amount: number, overrides: Body = {}) {
  return {
    id,
    type: 'expense',
    amount: -amount,
    currency: 'UZS',
    merchant: 'P2P PEREVOD',
    cardMask: '*0541',
    occurredAt: `${today}T10:15:00`,
    balanceAfter: null,
    status: 'pending',
    transactionId: null,
    suggestedAccountId: 'acc-1',
    suggestedCategoryId: null,
    createdAt: `${today}T10:16:00`,
    ...overrides,
  };
}

const usdt: CryptoCatalogCoin = {
  id: 'tether',
  code: 'CG:TETHER',
  symbol: 'USDT',
  name: 'Tether',
  icon_url: '/crypto/icons/tether',
};

/** Сервер с журналом запросов; `fail*` — сколько первых запросов упадёт. */
function serve(
  options: {
    accounts?: Body[];
    inbox?: Body[];
    failTransfer?: number;
    /** Сколько первых переводов запишется, но ответ потеряется. */
    loseTransfer?: number;
    failConfirm?: number;
    failDelete?: number;
  } = {},
) {
  const calls = {
    createdAccounts: [] as Body[],
    deleted: [] as string[],
    transfers: [] as Body[],
    openings: [] as Body[],
    confirms: [] as { id: string; body: Body }[],
  };
  let { failTransfer = 0, loseTransfer = 0, failConfirm = 0, failDelete = 0 } = options;
  const recorded = new Map<unknown, Body>();
  const inbox = options.inbox ?? [];
  const boom = () => HttpResponse.json({ message: 'boom' }, { status: 500 });

  server.use(
    http.get('*/api/accounts', () => HttpResponse.json(options.accounts ?? [card])),
    http.post('*/api/accounts', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.createdAccounts.push(body);
      return HttpResponse.json({
        ...accountResponse(`new-${calls.createdAccounts.length}`, body.name as string, []),
        color: body.color,
      });
    }),
    http.delete('*/api/accounts/:id', ({ params }) => {
      calls.deleted.push(params.id as string);
      if (failDelete-- > 0) return boom();
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/telegram-import/inbox', () =>
      HttpResponse.json({ items: inbox, count: inbox.length }),
    ),
    http.post('*/api/telegram-import/inbox/:id/confirm', async ({ params, request }) => {
      calls.confirms.push({ id: params.id as string, body: (await request.json()) as Body });
      if (failConfirm-- > 0) return boom();
      return HttpResponse.json({ success: true, counterpartId: null });
    }),
    http.get('*/api/crypto/currencies', () =>
      HttpResponse.json([cryptoCurrencyResponse('CG:TETHER', 'USDT', 1)]),
    ),
    uzsRatesHandler,
    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.transfers.push(body);
      if (failTransfer-- > 0) return HttpResponse.json({ message: 'Отказ' }, { status: 400 });
      const known = recorded.get(body.id) ?? { ...mockTransactionResponse, ...body };
      recorded.set(body.id, known);
      if (loseTransfer-- > 0) return HttpResponse.error();
      return HttpResponse.json({ ...known, id: `tx-${recorded.size}` });
    }),
    http.post('*/api/transactions/opening-position', async ({ request }) => {
      calls.openings.push((await request.json()) as Body);
      return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-open', type: 'adjustment' });
    }),
  );
  return calls;
}

let wrapper: ReturnType<typeof mountComposable>['wrapper'] | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  toastSpy.mockReset();
  await flushPromises();
  clearLocalStorage();
});

async function mountForm() {
  const mounted = mountComposable(() =>
    useAddCryptoForm(() => 'test-user-1', { baseCurrency: 'UZS', defaultAccountId: 'acc-1' }),
  );
  wrapper = mounted.wrapper;
  const form = mounted.result;
  await vi.waitFor(() => expect(form.place.value).not.toBeNull());
  await vi.waitFor(() => expect(form.currencies.value).toHaveLength(1));
  await flushPromises();
  return form;
}

/** Покупка 100 USDT за 1,3 млн сумов с карты. */
function fillTransfer(form: Awaited<ReturnType<typeof mountForm>>, sent = 1_300_000) {
  form.sent.value = sent;
  form.coin.value = usdt;
  form.received.value = 100;
}

describe('useAddCryptoForm', () => {
  it('по умолчанию: списание с основного счёта в его валюте, место — новый Binance', async () => {
    serve();
    const form = await mountForm();

    expect(form.sourceAccountId.value).toBe('acc-1');
    expect(form.sourceCurrency.value).toBe('UZS');
    expect(form.place.value).toEqual({ kind: 'catalog', placeId: 'binance' });
    expect(form.placeTarget.value).toEqual({ kind: 'new', name: 'Binance', color: '#F0B90B' });
    expect(form.canSubmit.value).toBe(false);
  });

  it('курс в разрезе и оценка в долларах по сегодняшнему курсу', async () => {
    serve();
    const form = await mountForm();
    fillTransfer(form);
    await flushPromises();

    expect(form.seam.value.state).toBe('rate');
    expect(form.seam.value.main.replace(/\u00a0/g, ' ')).toContain('13 000');
    expect(form.usdEstimate.value).toBe('≈ $100.00 по сегодняшнему курсу');
    expect(form.canSubmit.value).toBe(true);
  });

  it('больше остатка не списать, пока сумма не из уведомления банка', async () => {
    serve({ inbox: [inboxItem('imp-1', 2_500_000)] });
    const form = await mountForm();
    fillTransfer(form, 2_500_000);
    await flushPromises();

    expect(form.seam.value.state).toBe('error');
    expect(form.canSubmit.value).toBe(false);

    form.link(form.linkCandidates.value[0]);
    expect(form.canSubmit.value).toBe(true);
  });

  it('предлагает связать списание из подтверждения и снимает связь при смене счёта', async () => {
    serve({
      accounts: [card, cash],
      inbox: [inboxItem('imp-1', 1_300_000.4), inboxItem('imp-2', 900_000)],
    });
    const form = await mountForm();
    fillTransfer(form);
    await vi.waitFor(() => expect(form.linkCandidates.value.map((i) => i.id)).toEqual(['imp-1']));

    form.link(form.linkCandidates.value[0]);
    expect(form.sent.value).toBe(1_300_000.4);
    expect(form.linkedDate.value).toBe(today);
    expect(form.linkCandidates.value).toEqual([]);

    form.selectSource('acc-2', 'USD');
    expect(form.linkedImport.value).toBeNull();
  });

  it('создаёт счёт места, записывает перевод и закрывает связанное уведомление', async () => {
    const calls = serve({ inbox: [inboxItem('imp-1', 1_300_000)] });
    const form = await mountForm();
    fillTransfer(form);
    await vi.waitFor(() => expect(form.linkCandidates.value).toHaveLength(1));
    form.link(form.linkCandidates.value[0]);

    await expect(form.submit()).resolves.toBe(true);

    expect(calls.createdAccounts).toEqual([
      expect.objectContaining({
        name: 'Binance',
        color: '#F0B90B',
        icon: 'account_balance_wallet',
        balances: [],
      }),
    ]);
    expect(calls.transfers).toEqual([
      expect.objectContaining({
        accountId: 'acc-1',
        categoryId: 'transfer',
        type: 'transfer',
        amount: 1_300_000,
        currency: 'UZS',
        toAccountId: 'new-1',
        toAmount: 100,
        toCurrency: 'CG:TETHER',
        // Дата — момент списания из уведомления.
        date: `${today}T10:15:00`,
      }),
    ]);
    expect(calls.confirms).toEqual([
      { id: 'imp-1', body: { transactionId: 'tx-1', accountId: 'acc-1' } },
    ]);
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Криптовалюта добавлена',
        description: 'Счёт «Binance» создан, уведомление закрыто',
        variant: 'success',
      }),
    );
  });

  it('счёт с тем же именем без учёта регистра берёт, а не плодит дубль', async () => {
    const exchange = accountResponse('acc-bn', 'BINANCE', []);
    const calls = serve({ accounts: [card, exchange] });
    const form = await mountForm();
    fillTransfer(form);

    await expect(form.submit()).resolves.toBe(true);

    expect(calls.createdAccounts).toEqual([]);
    expect(calls.transfers[0]).toMatchObject({ toAccountId: 'acc-bn' });
  });

  it('перевод не прошёл — только что созданный счёт удаляется', async () => {
    const calls = serve({ failTransfer: 1 });
    const form = await mountForm();
    fillTransfer(form);

    await expect(form.submit()).resolves.toBe(false);
    expect(calls.deleted).toEqual(['new-1']);
    expect(toastSpy).toHaveBeenLastCalledWith(expect.objectContaining({ variant: 'error' }));

    await expect(form.submit()).resolves.toBe(true);
    expect(calls.transfers.at(-1)).toMatchObject({ toAccountId: 'new-2' });
  });

  it('счёт не удалился — повтор берёт его же, второго не создаёт', async () => {
    const calls = serve({ failTransfer: 1, failDelete: 1 });
    const form = await mountForm();
    fillTransfer(form);

    await expect(form.submit()).resolves.toBe(false);
    await expect(form.submit()).resolves.toBe(true);

    expect(calls.createdAccounts).toHaveLength(1);
    expect(calls.transfers.at(-1)).toMatchObject({ toAccountId: 'new-1' });
  });

  it('ответ потерян: счёт места остаётся, повтор идёт с тем же id и второго перевода не пишет', async () => {
    const calls = serve({ loseTransfer: 1 });
    const form = await mountForm();
    fillTransfer(form);

    await expect(form.submit()).resolves.toBe(false);
    // Вместе со счётом сервер удалил бы и перевод, а карта осталась бы списанной.
    expect(calls.deleted).toEqual([]);

    await expect(form.submit()).resolves.toBe(true);
    expect(calls.createdAccounts).toHaveLength(1);
    expect(calls.transfers[1].id).toBe(calls.transfers[0].id);
    expect(toastSpy).toHaveBeenLastCalledWith(expect.objectContaining({ variant: 'success' }));
  });

  it('ответ потерян, сумму исправили: записанный перевод назван, нового нет', async () => {
    const calls = serve({ loseTransfer: 1 });
    const form = await mountForm();
    fillTransfer(form);
    await form.submit();
    fillTransfer(form, 1_250_000);

    await expect(form.submit()).resolves.toBe(true);

    expect(calls.transfers[1].id).toBe(calls.transfers[0].id);
    const [toast] = toastSpy.mock.calls.at(-1)!;
    expect(toast).toMatchObject({ title: 'Уже записано', variant: 'warning' });
    expect(toast.description).toMatch(/^Перевод 1\s300\s000/);
  });

  /** Тот же экран поверх сервера, который помнит записи по id. */
  function serveLedger(options: Parameters<typeof serve>[0] = {}) {
    const calls = serve(options);
    const ledger = createDebtLedger();
    server.use(...ledger.handlers);
    return { calls, ledger };
  }

  function fillOpening(form: Awaited<ReturnType<typeof mountForm>>, paidUsd = 0) {
    form.mode.value = 'opening';
    form.coin.value = usdt;
    form.received.value = 50;
    form.paidUsd.value = paidUsd;
  }

  const alreadyRecorded = expect.objectContaining({ title: 'Уже записано', variant: 'warning' });

  it('ответ потерян, покупку сменили на начальную позицию: монеты не зачислены дважды', async () => {
    const { ledger } = serveLedger();
    const form = await mountForm();
    fillTransfer(form);
    ledger.dropNext('after');
    await form.submit();
    form.mode.value = 'opening';

    await expect(form.submit()).resolves.toBe(true);

    expect(ledger.expenses.size).toBe(1);
    expect(toastSpy).toHaveBeenLastCalledWith(alreadyRecorded);
  });

  it('начальная позиция: ответ потерян, повтор не удваивает монеты', async () => {
    const { ledger } = serveLedger();
    const form = await mountForm();
    fillOpening(form);
    ledger.dropNext('after');
    await expect(form.submit()).resolves.toBe(false);

    await expect(form.submit()).resolves.toBe(true);

    expect(ledger.expenses.size).toBe(1);
    expect(toastSpy).toHaveBeenLastCalledWith(expect.objectContaining({ variant: 'success' }));
  });

  it('начальная позиция записана, цену покупки исправили: об этом сказано', async () => {
    const { ledger } = serveLedger();
    const form = await mountForm();
    fillOpening(form, 50);
    ledger.dropNext('after');
    await form.submit();
    form.paidUsd.value = 40;

    await expect(form.submit()).resolves.toBe(true);

    expect(ledger.expenses.size).toBe(1);
    expect(toastSpy).toHaveBeenLastCalledWith(alreadyRecorded);
  });

  describe('уведомление уже начали записывать', () => {
    const purchase = { inbox: [inboxItem('imp-1', 1_300_000)] };

    async function linkPurchase(form: Awaited<ReturnType<typeof mountForm>>) {
      fillTransfer(form);
      await vi.waitFor(() => expect(form.linkCandidates.value).toHaveLength(1));
      form.link(form.linkCandidates.value[0]);
    }

    it('форму открыли заново: перевод второй раз не пишется', async () => {
      const { calls, ledger } = serveLedger(purchase);
      const form = await mountForm();
      await linkPurchase(form);
      ledger.dropNext('after');
      await form.submit();
      form.reset();
      await linkPurchase(form);

      await expect(form.submit()).resolves.toBe(true);

      expect(ledger.expenses.size).toBe(1);
      expect(calls.confirms).toHaveLength(1);
    });

    it('связали после потерянного ответа: пишется та же запись', async () => {
      const { ledger } = serveLedger(purchase);
      const form = await mountForm();
      fillTransfer(form);
      ledger.dropNext('after');
      await form.submit();
      await linkPurchase(form);

      await expect(form.submit()).resolves.toBe(true);

      expect(ledger.expenses.size).toBe(1);
    });
  });

  it('уведомление не закрылось — повтор только закрывает его, перевод второй раз не пишется', async () => {
    const calls = serve({ inbox: [inboxItem('imp-1', 1_300_000)], failConfirm: 1 });
    const form = await mountForm();
    fillTransfer(form);
    await vi.waitFor(() => expect(form.linkCandidates.value).toHaveLength(1));
    form.link(form.linkCandidates.value[0]);
    expect(form.locked.value).toBe(false);

    await expect(form.submit()).resolves.toBe(false);
    expect(toastSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Перевод записан',
        description: 'Но уведомление не закрылось. Нажмите «Добавить» ещё раз',
        variant: 'warning',
      }),
    );
    // Откат оптимистичного удаления вернул уведомление, связь цела.
    expect(form.linkedImport.value?.id).toBe('imp-1');
    // Перевод уже записан: правки повтор бы не забрал, поэтому форма заморожена.
    expect(form.locked.value).toBe(true);

    await expect(form.submit()).resolves.toBe(true);
    expect(form.locked.value).toBe(false);
    expect(calls.createdAccounts).toHaveLength(1);
    expect(calls.transfers).toHaveLength(1);
    expect(calls.confirms.map((c) => c.body.transactionId)).toEqual(['tx-1', 'tx-1']);
  });

  it('«Другое место» требует название и создаёт счёт с ним', async () => {
    const calls = serve();
    const form = await mountForm();
    fillTransfer(form);
    form.place.value = { kind: 'other' };

    expect(form.needsPlaceName.value).toBe(true);
    expect(form.canSubmit.value).toBe(false);

    form.otherName.value = '  Ledger ';
    expect(form.canSubmit.value).toBe(true);
    await expect(form.submit()).resolves.toBe(true);

    expect(calls.createdAccounts[0]).toMatchObject({ name: 'Ledger', color: OTHER_PLACE_COLOR });
  });

  it('тот же счёт и та же криптовалюта не сохраняются', async () => {
    const wallet = accountResponse('acc-w', 'Кошелёк', [balanceResponse('acc-w', 'CG:TETHER', 50)]);
    serve({ accounts: [wallet] });
    const form = await mountForm();
    form.selectSource('acc-w', 'CG:TETHER');
    form.place.value = { kind: 'account', accountId: 'acc-w' };
    form.sent.value = 10;
    form.coin.value = usdt;
    form.received.value = 10;

    expect(form.seam.value).toMatchObject({
      state: 'error',
      main: 'Тот же счёт и та же криптовалюта',
    });
    expect(form.canSubmit.value).toBe(false);
  });

  it('«Уже было» пишет начальную позицию на счёт места, уплаченное — только если вписано', async () => {
    const calls = serve();
    const form = await mountForm();
    form.mode.value = 'opening';
    form.coin.value = usdt;
    form.received.value = 50;

    expect(form.canSubmit.value).toBe(true);
    await expect(form.submit()).resolves.toBe(true);

    expect(calls.transfers).toEqual([]);
    expect(calls.openings).toHaveLength(1);
    expect(calls.openings[0]).toMatchObject({
      accountId: 'new-1',
      currency: 'CG:TETHER',
      amount: 50,
    });
    expect(calls.openings[0]).not.toHaveProperty('usdValue');
    expect(Number.isNaN(Date.parse(calls.openings[0].date as string))).toBe(false);
  });

  it('открытие с «У меня уже есть счёт» ставит местом другой счёт, а не источник', async () => {
    serve({ accounts: [card, cash] });
    const form = await mountForm();

    form.reset({ existingAccount: true });
    expect(form.place.value).toEqual({ kind: 'account', accountId: 'acc-2' });

    form.reset({ place: { kind: 'catalog', placeId: 'okx' } });
    expect(form.place.value).toEqual({ kind: 'catalog', placeId: 'okx' });
  });
});
