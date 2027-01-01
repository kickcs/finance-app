import { http, HttpResponse } from 'msw';

export interface MockDebtResponse {
  id: string;
  userId: string;
  name: string;
  totalAmount: number;
  remainingAmount: number;
  monthlyPayment: number | null;
  nextPaymentDate: string | null;
  createdAt: string;
  debtType: 'given' | 'taken';
  personName: string;
  accountId: string;
  transactionId: string | null;
  closeTransactionId: string | null;
  isClosed: boolean;
  currency: string;
  sourceTransactionId: string | null;
  description: string | null;
  closedAt: string | null;
  forgivenAmount: number;
  isPrivate: boolean;
  feeAmount: number;
}

export function buildMockDebtResponse(
  body: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: `debt-${Date.now()}`,
    userId: 'test-user-1',
    name: body.name,
    totalAmount: body.totalAmount,
    remainingAmount: body.remainingAmount,
    monthlyPayment: null,
    nextPaymentDate: null,
    createdAt: new Date().toISOString(),
    debtType: body.debtType,
    personName: body.personName,
    accountId: body.accountId,
    transactionId: body.transactionId ?? null,
    closeTransactionId: null,
    isClosed: false,
    currency: body.currency,
    sourceTransactionId: body.sourceTransactionId ?? null,
    description: null,
    closedAt: null,
    forgivenAmount: 0,
    isPrivate: false,
    feeAmount: 0,
    ...overrides,
  };
}

// --- Mock debt objects (camelCase = backend format) ---

export const mockGivenDebtResponse: MockDebtResponse = {
  id: 'debt-1',
  userId: 'test-user-1',
  name: 'Долг от Алексей',
  totalAmount: 50000,
  remainingAmount: 30000,
  monthlyPayment: null,
  nextPaymentDate: null,
  createdAt: '2025-01-15T12:00:00.000Z',
  debtType: 'given',
  personName: 'Алексей',
  accountId: 'acc-1',
  transactionId: 'tx-debt-1',
  closeTransactionId: null,
  isClosed: false,
  currency: 'UZS',
  sourceTransactionId: null,
  description: null,
  closedAt: null,
  forgivenAmount: 0,
  isPrivate: false,
  feeAmount: 0,
};

export const mockTakenDebtResponse: MockDebtResponse = {
  id: 'debt-2',
  userId: 'test-user-1',
  name: 'Долг для Мария',
  totalAmount: 100000,
  remainingAmount: 100000,
  monthlyPayment: null,
  nextPaymentDate: '2025-03-01T00:00:00.000Z',
  createdAt: '2025-02-01T12:00:00.000Z',
  debtType: 'taken',
  personName: 'Мария',
  accountId: 'acc-1',
  transactionId: 'tx-debt-2',
  closeTransactionId: null,
  isClosed: false,
  currency: 'UZS',
  sourceTransactionId: null,
  description: null,
  closedAt: null,
  forgivenAmount: 0,
  isPrivate: false,
  feeAmount: 0,
};

export const mockClosedDebtResponse: MockDebtResponse = {
  id: 'debt-3',
  userId: 'test-user-1',
  name: 'Долг от Иван',
  totalAmount: 20000,
  remainingAmount: 0,
  monthlyPayment: null,
  nextPaymentDate: null,
  createdAt: '2025-01-01T12:00:00.000Z',
  debtType: 'given',
  personName: 'Иван',
  accountId: 'acc-1',
  transactionId: 'tx-debt-3',
  closeTransactionId: 'tx-close-3',
  isClosed: true,
  currency: 'UZS',
  sourceTransactionId: null,
  description: null,
  closedAt: '2025-02-01T12:00:00.000Z',
  forgivenAmount: 0,
  isPrivate: false,
  feeAmount: 0,
};

export const mockOverdueDebtResponse = {
  ...mockTakenDebtResponse,
  id: 'debt-4',
  name: 'Долг для Сергей',
  personName: 'Сергей',
  nextPaymentDate: '2024-01-01T00:00:00.000Z',
};

/** Second given debt from same person (Алексей), for grouped view testing */
export const mockSecondGivenDebtResponse = {
  ...mockGivenDebtResponse,
  id: 'debt-5',
  name: 'Долг от Алексей #2',
  totalAmount: 20000,
  remainingAmount: 20000,
  createdAt: '2025-02-10T12:00:00.000Z',
  transactionId: 'tx-debt-5',
};

/** Все известные моки долгов — общий источник для поиска по id. */
export const mockDebtResponses: MockDebtResponse[] = [
  mockGivenDebtResponse,
  mockTakenDebtResponse,
  mockClosedDebtResponse,
  mockOverdueDebtResponse,
  mockSecondGivenDebtResponse,
];

export function findMockDebt(id: string): MockDebtResponse | undefined {
  return mockDebtResponses.find((d) => d.id === id);
}

/** Часть тела `POST /debts/close-all`, от которой зависит расчёт. */
export interface CloseAllPreviewBody {
  debtIds: string[];
  paymentAmount?: number;
  forgiveRemainder?: boolean;
  settleWithWork?: boolean;
}

/** Тело `POST /debts/close-all`. */
export interface CloseAllBody extends CloseAllPreviewBody {
  id?: string;
  accountId: string;
  excessCategoryId?: string;
  date?: string;
  workNote?: string;
  workCategoryId?: string;
}

export interface CloseAllResultResponse {
  settlementId: string;
  debts: MockDebtResponse[];
  paymentTransactionIds: string[];
  offsetAmount: number;
  excess: number;
}

/** Ответ исполнения «Закрыть все»; незаданное — пустой расчёт. */
export function closeAllResultResponse(
  overrides: Partial<CloseAllResultResponse> = {},
): CloseAllResultResponse {
  return {
    settlementId: 'settlement-1',
    debts: [],
    paymentTransactionIds: [],
    offsetAmount: 0,
    excess: 0,
    ...overrides,
  };
}

/** Долг после полного закрытия: остаток нулевой, закрыт сейчас. */
export function closedDebtResponse(debt: MockDebtResponse): MockDebtResponse {
  return {
    ...debt,
    remainingAmount: 0,
    isClosed: true,
    closedAt: new Date().toISOString(),
  };
}

/**
 * Долги после «Закрыть все» тем же порядком, что у сервера: старые первыми, сумма гасит их по
 * очереди, без суммы — весь остаток, прощение закрывает недоплаченные.
 */
export function settleMockDebts(debts: MockDebtResponse[], body: CloseAllPreviewBody) {
  const sorted = [...debts].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  let budget = body.paymentAmount ?? sorted.reduce((sum, d) => sum + d.remainingAmount, 0);
  return sorted.map((debt) => {
    const paid = Math.min(budget, debt.remainingAmount);
    budget -= paid;
    const forgiven = body.forgiveRemainder ? debt.remainingAmount - paid : 0;
    const remaining = debt.remainingAmount - paid - forgiven;
    return remaining > 0
      ? { ...debt, remainingAmount: remaining }
      : { ...closedDebtResponse(debt), forgivenAmount: debt.forgivenAmount + forgiven };
  });
}

export function buildPaginatedDebtsResponse(debts: MockDebtResponse[]) {
  const groupMap = new Map<string, MockDebtResponse[]>();
  for (const debt of debts) {
    const key = `${debt.personName}::${debt.debtType}`;
    if (!groupMap.has(key)) groupMap.set(key, []);
    groupMap.get(key)!.push(debt);
  }

  const groups = Array.from(groupMap.entries()).map(([key, groupDebts]) => {
    const [personName, debtType] = key.split('::');
    return { personName, debtType, debts: groupDebts };
  });

  const totalGiven: Record<string, number> = {};
  const totalTaken: Record<string, number> = {};
  for (const debt of debts) {
    if (debt.debtType === 'given') {
      totalGiven[debt.currency] = (totalGiven[debt.currency] ?? 0) + debt.remainingAmount;
    } else {
      totalTaken[debt.currency] = (totalTaken[debt.currency] ?? 0) + debt.remainingAmount;
    }
  }

  return {
    groups,
    totalSummary: { totalGiven, totalTaken },
    nextCursor: null,
    hasMore: false,
    totalDebtsCount: debts.length,
  };
}

export const debtHandlers = [
  // GET paginated debts (must be before GET :id to avoid wildcard match)
  http.get('*/api/debts/paginated', () => {
    return HttpResponse.json(buildPaginatedDebtsResponse([]));
  }),

  // GET single debt (must be before GET list to avoid wildcard match)
  http.get('*/api/debts/:id', ({ params }) => {
    const id = params.id as string;
    const found = findMockDebt(id);
    if (found) return HttpResponse.json(found);
    return HttpResponse.json({ message: 'Not found' }, { status: 404 });
  }),

  http.post('*/api/debts', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json(buildMockDebtResponse(body));
  }),

  http.post('*/api/debts/close-all', async ({ request }) => {
    const body = (await request.json()) as CloseAllBody;
    const debts = body.debtIds.flatMap((id) => findMockDebt(id) ?? []);
    return HttpResponse.json(
      closeAllResultResponse({
        debts: settleMockDebts(debts, body),
        paymentTransactionIds: debts.map((d) => `tx-payment-${d.id}`),
      }),
    );
  }),

  http.post('*/api/debts/settlements/:settlementId/reverse', () => {
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('*/api/debts/:id/reopen', ({ params }) => {
    return HttpResponse.json({
      ...mockClosedDebtResponse,
      id: params.id,
      isClosed: false,
      closedAt: null,
      closeTransactionId: null,
      forgivenAmount: 0,
      remainingAmount: mockClosedDebtResponse.totalAmount,
    });
  }),

  http.patch('*/api/debts/:id', async ({ request, params }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({
      ...mockGivenDebtResponse,
      id: params.id,
      ...body,
    });
  }),

  http.delete('*/api/debts/:id', () => {
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('*/api/debts', () => {
    return HttpResponse.json([]);
  }),
];
