import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import { http, HttpResponse } from 'msw';
import { createTestQueryClient, mockUser, mountComposable } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { useAccounts } from '@/entities/account';
import { debtQueryKeys } from '@/entities/debt';
import { useRecentTransactions } from '@/entities/transaction';
import { useToast } from '@/shared/lib/composables/useToast';
import { useDashboardQuickActions } from './useDashboardQuickActions';

const COFFEE = { id: 'qa-1', label: 'Кофе', categoryId: 'groceries', accountId: 'acc-1' };

const { toasts, dismissAll } = useToast();
let queryClient: ReturnType<typeof createTestQueryClient>;
let wrapper: ReturnType<typeof mountComposable>['wrapper'] | null = null;

/** Читаем так же, как Главная: через `useRecentTransactions` и `useAccounts`. */
async function renderHome() {
  server.use(
    http.get('*/api/accounts', () =>
      HttpResponse.json([
        {
          ...mockAccountResponse,
          name: 'Humo',
          balances: [{ ...mockAccountResponse.balances[0], balance: 100_000 }],
        },
      ]),
    ),
  );
  const mounted = mountComposable(
    () => {
      const { transactions } = useRecentTransactions(mockUser.id, 10);
      const { accounts } = useAccounts(mockUser.id);
      const { handleClick } = useDashboardQuickActions(
        computed(() => []),
        mockUser.id,
      );
      return {
        tap: (amount: number) => handleClick({ ...COFFEE, amount }),
        rows: () => transactions.value,
        isReady: () => accounts.value.length > 0,
      };
    },
    { provideAuth: { user: mockUser }, queryClient },
  );
  wrapper = mounted.wrapper;
  const home = mounted.result;
  await vi.waitFor(() => expect(home.isReady()).toBe(true));
  return home;
}

describe('быстрая трата в один тап', () => {
  beforeEach(() => {
    dismissAll();
    queryClient = createTestQueryClient();
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('записывает расход и показывает остаток «до и после» в одной плашке', async () => {
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('*/api/transactions', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(mockTransactionResponse);
      }),
    );
    const home = await renderHome();
    const tapped = home.tap(15_000);

    expect(toasts.value[0]).toMatchObject({ variant: 'pending', balance: { account: 'Humo' } });
    expect(toasts.value[0].balance?.after.replace(/\s/g, ' ')).toBe('85 000');
    await tapped;

    expect(body).toMatchObject({ amount: 15_000, type: 'expense', description: 'Кофе' });
    expect(toasts.value).toHaveLength(1);
    expect(toasts.value[0]).toMatchObject({ variant: 'success', action: { label: 'Отменить' } });
  });

  it('отмена операции, уже удалённой из «Истории», — тоже отмена', async () => {
    server.use(
      http.delete('*/api/transactions/:id', () => new HttpResponse(null, { status: 404 })),
    );
    const home = await renderHome();
    await home.tap(15_000);

    await expect(toasts.value[0].action!.onClick()).resolves.toBe(true);
    expect(toasts.value.map((t) => t.title)).not.toContain('Не удалось отменить');
  });

  it('отмена перечитывает и долги: операцию могли успеть разделить', async () => {
    const debtsKey = debtQueryKeys.list(mockUser.id);
    queryClient.setQueryDefaults(debtsKey, { gcTime: Infinity });
    const home = await renderHome();
    await home.tap(15_000);
    queryClient.setQueryData(debtsKey, []);

    await toasts.value[0].action!.onClick();
    expect(queryClient.getQueryState(debtsKey)?.isInvalidated).toBe(true);
  });

  it('сервер отказал в отмене — говорим об этом, операция остаётся', async () => {
    server.use(
      http.get('*/api/transactions', () =>
        HttpResponse.json({ data: [mockTransactionResponse], nextCursor: null, hasMore: false }),
      ),
      http.delete('*/api/transactions/:id', () => new HttpResponse(null, { status: 500 })),
    );
    const home = await renderHome();
    await home.tap(15_000);

    await expect(toasts.value[0].action!.onClick()).resolves.toBe(false);
    expect(toasts.value.map((t) => t.title)).toContain('Не удалось отменить');
    expect(home.rows().map((t) => t.id)).toEqual([mockTransactionResponse.id]);
  });
});
