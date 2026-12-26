import { describe, it, expect, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { useImportedTransactions } from './useImportedTransactions';

const INBOX_RESPONSE = {
  items: [
    {
      id: 'imp-1',
      type: 'expense',
      amount: 1700,
      currency: 'UZS',
      merchant: 'TRANSPORT TOLOV>TOS',
      cardMask: '*1951',
      occurredAt: '2026-06-12T17:11:00.000Z',
      balanceAfter: 12543101.08,
      status: 'pending',
      transactionId: null,
      suggestedAccountId: 'acc-1',
      suggestedCategoryId: 'cat-1',
      createdAt: '2026-06-12T17:12:00.000Z',
    },
  ],
  count: 1,
};

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

function mountComposable() {
  let result!: ReturnType<typeof useImportedTransactions>;
  const Stub = defineComponent({
    setup() {
      result = useImportedTransactions(() => 'user-1');
      return () => h('div');
    },
  });
  wrapper = renderWithProviders(Stub);
  return result;
}

afterEach(async () => {
  server.resetHandlers();
  wrapper?.unmount();
  wrapper = null;
  await flushPromises();
});

describe('useImportedTransactions', () => {
  it('загружает инбокс и трансформирует в snake_case', async () => {
    server.use(http.get('*/api/telegram-import/inbox', () => HttpResponse.json(INBOX_RESPONSE)));
    const result = mountComposable();
    await flushPromises();
    expect(result.pendingCount.value).toBe(1);
    expect(result.items.value[0]).toMatchObject({
      id: 'imp-1',
      card_mask: '*1951',
      suggested_account_id: 'acc-1',
      suggested_category_id: 'cat-1',
      occurred_at: '2026-06-12T17:11:00.000Z',
    });
  });

  it('confirm отправляет payload', async () => {
    let confirmBody: unknown = null;
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json(INBOX_RESPONSE)),
      http.post('*/api/telegram-import/inbox/imp-1/confirm', async ({ request }) => {
        confirmBody = await request.json();
        return HttpResponse.json({ success: true, counterpartId: null });
      }),
    );
    const result = mountComposable();
    await flushPromises();
    await result.confirmImported('imp-1', { transactionId: 'tx-9', accountId: 'acc-1' });
    expect(confirmBody).toEqual({ transactionId: 'tx-9', accountId: 'acc-1' });
  });

  it('confirm удаляет элемент из кэша инбокса без полного рефетча', async () => {
    let inboxCalls = 0;
    server.use(
      http.get('*/api/telegram-import/inbox', () => {
        inboxCalls += 1;
        return HttpResponse.json(INBOX_RESPONSE);
      }),
      http.post('*/api/telegram-import/inbox/imp-1/confirm', () =>
        HttpResponse.json({ success: true, counterpartId: null }),
      ),
    );
    const result = mountComposable();
    await flushPromises();
    expect(result.items.value).toHaveLength(1);

    await result.confirmImported('imp-1', { transactionId: 'tx-9', accountId: 'acc-1' });
    await flushPromises();

    // Элемент убран из кэша синхронно, повторного GET инбокса не было
    expect(result.items.value).toHaveLength(0);
    expect(result.pendingCount.value).toBe(0);
    expect(inboxCalls).toBe(1);
  });

  it('dismiss удаляет элемент из кэша инбокса', async () => {
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json(INBOX_RESPONSE)),
      http.post('*/api/telegram-import/inbox/imp-1/dismiss', () =>
        HttpResponse.json({ success: true }),
      ),
    );
    const result = mountComposable();
    await flushPromises();
    await result.dismissImported('imp-1');
    await flushPromises();
    expect(result.items.value).toHaveLength(0);
  });

  it('dismiss убирает элемент из кэша сразу, не дожидаясь ответа сервера', async () => {
    let resolveDismiss!: () => void;
    const dismissPending = new Promise<void>((resolve) => {
      resolveDismiss = resolve;
    });
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json(INBOX_RESPONSE)),
      http.post('*/api/telegram-import/inbox/imp-1/dismiss', async () => {
        await dismissPending;
        return HttpResponse.json({ success: true });
      }),
    );
    const result = mountComposable();
    await flushPromises();

    const call = result.dismissImported('imp-1');
    await flushPromises();
    // Ответ сервера ещё не пришёл, а элемент уже убран.
    expect(result.items.value).toHaveLength(0);

    resolveDismiss();
    await call;
  });

  it('dismiss откатывает кэш при ошибке сервера', async () => {
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json(INBOX_RESPONSE)),
      http.post('*/api/telegram-import/inbox/imp-1/dismiss', () =>
        HttpResponse.json({ error: 'fail' }, { status: 500 }),
      ),
    );
    const result = mountComposable();
    await flushPromises();

    await expect(result.dismissImported('imp-1')).rejects.toThrow();
    await flushPromises();
    expect(result.items.value).toHaveLength(1);
  });

  it('confirm с counterpartId удаляет из кэша обе ноги перевода', async () => {
    const second = {
      ...INBOX_RESPONSE.items[0],
      id: 'imp-2',
      type: 'income',
    };
    server.use(
      http.get('*/api/telegram-import/inbox', () =>
        HttpResponse.json({ items: [INBOX_RESPONSE.items[0], second], count: 2 }),
      ),
      http.post('*/api/telegram-import/inbox/imp-1/confirm', () =>
        HttpResponse.json({ success: true, counterpartId: 'imp-2' }),
      ),
    );
    const result = mountComposable();
    await flushPromises();
    expect(result.items.value).toHaveLength(2);

    await result.confirmImported('imp-1', {
      transactionId: 'tx-9',
      accountId: 'acc-1',
      toAccountId: 'acc-2',
    });
    await flushPromises();

    expect(result.items.value).toHaveLength(0);
    expect(result.pendingCount.value).toBe(0);
  });

  it('сбой одного подтверждения не возвращает в список соседа, который уже закрылся', async () => {
    const items = ['imp-1', 'imp-2', 'imp-3'].map((id) => ({ ...INBOX_RESPONSE.items[0], id }));
    let failSecond!: () => void;
    const secondPending = new Promise<void>((resolve) => (failSecond = resolve));
    server.use(
      http.get('*/api/telegram-import/inbox', () => HttpResponse.json({ items, count: 3 })),
      http.post('*/api/telegram-import/inbox/imp-2/confirm', async () => {
        await secondPending;
        return HttpResponse.json({ message: 'boom' }, { status: 500 });
      }),
      http.post('*/api/telegram-import/inbox/imp-1/confirm', () =>
        HttpResponse.json({ success: true, counterpartId: null }),
      ),
    );
    const result = mountComposable();
    await flushPromises();

    const second = result.confirmImported('imp-2', { transactionId: 'tx-2', accountId: 'acc-1' });
    await flushPromises();
    await result.confirmImported('imp-1', { transactionId: 'tx-1', accountId: 'acc-1' });
    failSecond();
    await expect(second).rejects.toThrow();

    expect(result.items.value.map((i) => i.id)).toEqual(['imp-2', 'imp-3']);
    expect(result.pendingCount.value).toBe(2);
  });
});
