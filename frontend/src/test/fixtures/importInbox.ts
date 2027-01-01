import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockCategoryResponses } from '@/test/mocks/handlers/categories';
import type { MockDebtResponse } from '@/test/mocks/handlers/debts';
import { mockProfileResponse } from '@/test/mocks/handlers/profiles';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { balanceResponse } from './crypto';

export type Body = Record<string, unknown>;

export const IMPORT_OCCURRED_AT = '2026-12-03T18:35:00.000Z';

export const importCard = {
  ...mockAccountResponse,
  id: 'acc-1',
  name: 'Хамкор',
  balances: [balanceResponse('acc-1', 'UZS', 5_000_000)],
};

/** Обычный расход, о котором всё известно: сразу готов к записи. */
export function inboxItem(id: string, overrides: Body = {}): Body {
  return {
    id,
    type: 'expense',
    amount: -45_000,
    currency: 'UZS',
    merchant: 'KORZINKA',
    cardMask: '*1951',
    occurredAt: IMPORT_OCCURRED_AT,
    balanceAfter: null,
    status: 'pending',
    transactionId: null,
    suggestedAccountId: 'acc-1',
    suggestedCategoryId: 'cat-groceries',
    isCashWithdrawal: false,
    suggestedToAccountId: null,
    createdAt: IMPORT_OCCURRED_AT,
    ...overrides,
  };
}

/** Сервер разбора импортов с журналом записей. */
export function serveImports(options: {
  inbox: Body[];
  accounts?: Body[];
  categories?: Body[];
  debts?: MockDebtResponse[];
  dashboardSettings?: Body | null;
  /** Сколько первых подтверждений упадёт. */
  failConfirm?: number;
  /** Решает, упадёт ли запись операции. */
  failTransaction?: (body: Body) => boolean;
}) {
  const calls = {
    accounts: [] as Body[],
    transactions: [] as Body[],
    confirms: [] as { id: string; body: Body }[],
    dismissed: [] as string[],
    profile: [] as Body[],
  };
  let inbox = options.inbox;
  let failConfirm = options.failConfirm ?? 0;
  let profile: Body = {
    ...mockProfileResponse,
    dashboardSettings: options.dashboardSettings ?? null,
  };
  const close = (id: unknown) => (inbox = inbox.filter((item) => item.id !== id));

  server.use(
    http.get('*/api/accounts', () => HttpResponse.json(options.accounts ?? [importCard])),
    http.post('*/api/categories/initialize-defaults', () =>
      HttpResponse.json(options.categories ?? mockCategoryResponses),
    ),
    http.get('*/api/debts', () => HttpResponse.json(options.debts ?? [])),
    http.get('*/api/profiles/me', () => HttpResponse.json(profile)),
    http.post('*/api/profiles/get-or-create', () => HttpResponse.json(profile)),
    http.patch('*/api/profiles/me', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.profile.push(body);
      profile = { ...profile, ...body };
      return HttpResponse.json(profile);
    }),
    http.get('*/api/telegram-import/inbox', () =>
      HttpResponse.json({ items: inbox, count: inbox.length }),
    ),
    http.post('*/api/accounts', async ({ request }) => {
      const body = (await request.json()) as Body;
      calls.accounts.push(body);
      return HttpResponse.json({ ...mockAccountResponse, id: 'acc-place', name: body.name });
    }),
    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as Body;
      if (options.failTransaction?.(body)) {
        return HttpResponse.json({ message: 'Недостаточно средств' }, { status: 400 });
      }
      calls.transactions.push(body);
      return HttpResponse.json({
        ...mockTransactionResponse,
        id: `tx-${calls.transactions.length}`,
        type: body.type,
        accountId: body.accountId,
        toAccountId: body.toAccountId ?? null,
      });
    }),
    http.post('*/api/telegram-import/inbox/:id/confirm', async ({ params, request }) => {
      calls.confirms.push({ id: params.id as string, body: (await request.json()) as Body });
      if (failConfirm-- > 0) return HttpResponse.json({ message: 'boom' }, { status: 500 });
      close(params.id);
      return HttpResponse.json({ success: true, counterpartId: null });
    }),
    http.post('*/api/telegram-import/inbox/:id/dismiss', ({ params }) => {
      calls.dismissed.push(params.id as string);
      close(params.id);
      return HttpResponse.json({ success: true });
    }),
  );
  return calls;
}
