import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { createTestRouter, mockUser, renderWithProviders } from '@/test/test-utils';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockDivergenceResponse as DIVERGENCE } from '@/test/mocks/handlers/divergences';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { useToast } from '@/shared/lib/composables/useToast';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import DivergenceNotice from './DivergenceNotice.vue';

const { toasts, dismissAll } = useToast();
let wrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  dismissAll();
  await flushPromises();
});

/** Сервер сверки: помнит скрытое и выровненное, `failAlign` — ответы на первые выравнивания. */
function serveReconciliation(
  items: (typeof DIVERGENCE)[] = [DIVERGENCE],
  failAlign: (() => Response)[] = [],
) {
  const calls = {
    hidden: [] as unknown[],
    aligned: [] as { id: string }[],
    deleted: [] as string[],
  };
  let shown = items;
  server.use(
    http.get('*/api/accounts', () =>
      HttpResponse.json([
        { ...mockAccountResponse, id: 'acc-1', name: 'Хамкор' },
        { ...mockAccountResponse, id: 'acc-2', name: 'Кредитка' },
      ]),
    ),
    http.get('*/api/telegram-import/divergences', () => HttpResponse.json({ items: shown })),
    http.put('*/api/telegram-import/cards/:mask/hidden-difference', async ({ params, request }) => {
      const { difference } = (await request.json()) as { difference: number | null };
      calls.hidden.push({ mask: params.mask, difference });
      shown = difference === null ? items : [];
      return HttpResponse.json({ success: true });
    }),
    http.post('*/api/telegram-import/cards/:mask/align', async ({ request }) => {
      calls.aligned.push((await request.json()) as { id: string });
      const fail = failAlign.shift();
      if (fail) return fail();
      shown = [];
      return HttpResponse.json({ ...mockTransactionResponse, id: 'adj-1', type: 'adjustment' });
    }),
    http.delete('*/api/transactions/:id', ({ params }) => {
      calls.deleted.push(params.id as string);
      shown = items;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

async function render(accountId?: string) {
  const router = createTestRouter([
    { path: '/', component: { template: '<div />' } },
    {
      path: '/transactions/new',
      name: ROUTE_NAMES.NEW_TRANSACTION,
      component: { template: '<div />' },
    },
  ]);
  await router.push('/');
  wrapper = renderWithProviders(DivergenceNotice, {
    router,
    props: { accountId },
    provideAuth: { user: mockUser },
  });
  await flushPromises();
  await flushPromises();
  return router;
}

const notices = () =>
  wrapper!.findAll('[data-testid="divergence"]').map((n) =>
    n
      .text()
      .replace(/[\u00a0\u202f]/g, ' ')
      .replace(/\s+/g, ' '),
  );
const press = async (label: string) => {
  const button = wrapper!
    .findAll('button')
    .find((b) => b.text() === label || b.attributes('aria-label') === label);
  if (!button) throw new Error(`Нет кнопки ${label}`);
  await button.trigger('click');
  await flushPromises();
  await flushPromises();
};
const HIDE = 'Скрыть, пока разница не изменится';

describe('DivergenceNotice', () => {
  it('говорит, на сколько, у какого счёта и с какого уведомления разошлось', async () => {
    serveReconciliation();
    await render();

    const [notice] = notices();
    expect(notice).toContain('Хамкор не сходится с банком');
    expect(notice).toContain('В банке на 300 000 UZS меньше, чем в приложении');
    expect(notice).toContain('700 000');
    expect(notice).toContain('1 000 000');
    expect(notice).toContain('Учли неподтверждённые операции: 2');
    expect(notice).toContain('KORZINKA');
  });

  it('на экране счёта — только его расхождение, без названия счёта', async () => {
    serveReconciliation([
      DIVERGENCE,
      { ...DIVERGENCE, accountId: 'acc-2', cardMask: '*0002', difference: 5_000 },
    ]);
    await render('acc-2');

    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('Не сходится с банком');
    expect(notices()[0]).toContain('на 5 000 UZS больше');
  });

  it('остатки ни разу не сходились — не выдумывает, когда', async () => {
    serveReconciliation([{ ...DIVERGENCE, lastMatchedAt: null }]);
    await render();
    expect(notices()[0]).not.toContain('Сходилось');
    expect(notices()[0]).toContain('Не сходится с');
  });

  it('остатки сходятся — на экране ничего', async () => {
    serveReconciliation([]);
    await render();
    expect(notices()).toEqual([]);
  });

  it('«Добавить операцию» открывает форму с суммой, счётом, видом и датой', async () => {
    serveReconciliation();
    const router = await render();
    await press('Добавить операцию');

    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.NEW_TRANSACTION);
    expect(router.currentRoute.value.query).toEqual({
      type: 'expense',
      accountId: 'acc-1',
      amount: '300000',
      currency: 'UZS',
      date: DIVERGENCE.divergedAt,
    });
  });

  it('«Выровнять» убирает расхождение, «Отменить» в тосте возвращает', async () => {
    const calls = serveReconciliation();
    await render();
    await press('Выровнять');

    expect(calls.aligned).toEqual([{ id: expect.any(String), difference: -300_000 }]);
    expect(notices()).toEqual([]);

    expect(toasts.value[0].title).toBe('Остаток выровнен');
    await toasts.value[0].action!.onClick();
    await flushPromises();
    expect(calls.deleted).toEqual(['adj-1']);
    expect(notices()).toHaveLength(1);
  });

  it('ответ потерялся — повтор идёт с тем же ключом', async () => {
    const calls = serveReconciliation([DIVERGENCE], [() => HttpResponse.error()]);
    await render();
    await press('Выровнять');
    expect(toasts.value[0]).toMatchObject({
      title: 'Не удалось выровнять остаток',
      variant: 'error',
    });

    await press('Выровнять');
    expect(calls.aligned).toHaveLength(2);
    expect(calls.aligned[1].id).toBe(calls.aligned[0].id);
    expect(notices()).toEqual([]);
  });

  it('выровнялось, но ответ потерялся — новое расхождение той же карты идёт со своим ключом', async () => {
    const next = { ...DIVERGENCE, difference: -50_000, divergedAt: '2026-12-11T10:05:00.000Z' };
    const calls = serveReconciliation(
      [DIVERGENCE],
      [
        () => {
          server.use(
            http.get('*/api/telegram-import/divergences', () =>
              HttpResponse.json({ items: [next] }),
            ),
          );
          return HttpResponse.error();
        },
      ],
    );
    await render();
    await press('Выровнять');
    expect(notices()[0]).toContain('50 000');

    await press('Выровнять');
    expect(calls.aligned).toHaveLength(2);
    expect(calls.aligned[1].id).not.toBe(calls.aligned[0].id);
  });

  it('«Вернуть» не прошло — говорит об этом', async () => {
    serveReconciliation();
    await render();
    await press(HIDE);
    server.use(
      http.put('*/api/telegram-import/cards/:mask/hidden-difference', () => HttpResponse.error()),
    );

    const [hidden] = toasts.value;
    expect(await hidden.action!.onClick()).toBe(false);
    expect(toasts.value[0]).toMatchObject({ title: 'Не удалось вернуть', variant: 'error' });
  });

  it('разница успела измениться — говорит об этом и показывает новую', async () => {
    const calls = serveReconciliation(
      [DIVERGENCE],
      [
        () => {
          server.use(
            http.get('*/api/telegram-import/divergences', () =>
              HttpResponse.json({ items: [{ ...DIVERGENCE, difference: -200_000 }] }),
            ),
          );
          return HttpResponse.json({ message: 'Разница с банком изменилась' }, { status: 409 });
        },
      ],
    );
    await render();
    await press('Выровнять');

    expect(calls.aligned).toHaveLength(1);
    expect(toasts.value[0].description).toBe('Разница с банком изменилась');
    expect(notices()[0]).toContain('на 200 000');
  });

  it('крестик скрывает, «Вернуть» в тосте возвращает', async () => {
    const calls = serveReconciliation();
    await render();
    await press(HIDE);
    expect(calls.hidden).toEqual([{ mask: '*0001', difference: -300_000 }]);
    expect(notices()).toEqual([]);

    await toasts.value[0].action!.onClick();
    await flushPromises();
    expect(calls.hidden.at(-1)).toEqual({ mask: '*0001', difference: null });
    expect(notices()).toHaveLength(1);
  });
});
