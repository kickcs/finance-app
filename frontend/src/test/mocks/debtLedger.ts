import { http, HttpResponse } from 'msw';
import {
  closeAllResultResponse,
  findMockDebt,
  settleMockDebts,
  type CloseAllBody,
  type MockDebtResponse,
} from './handlers/debts';
import { mockTransactionResponse } from './handlers/transactions';

interface ShareBody {
  id?: string;
  personName: string;
  amount: number;
  name?: string;
}

export interface SplitBody {
  transaction: {
    id: string;
    accountId: string;
    categoryId: string;
    amount: number;
    currency: string;
    date: string;
    description?: string | null;
    secondPart?: { accountId: string; amount: number } | null;
  };
  participants: ShareBody[];
}

export interface IssueBody {
  id: string;
  transactionId?: string | null;
  debtType: 'given' | 'taken';
  personName: string;
  amount: number;
  currency: string;
  accountId?: string | null;
  date: string;
  name?: string;
  description?: string | null;
  feeAmount?: number;
  isPrivate?: boolean;
  nextPaymentDate?: string | null;
}

/** Обычная операция: поля, которых сервер не меняет, возвращаются как пришли. */
export interface OperationBody {
  id: string;
  accountId: string;
  categoryId: string;
  amount: number;
  currency: string;
  type: 'income' | 'expense' | 'transfer' | 'adjustment';
  date: string;
  description?: string | null;
  toAccountId?: string | null;
  toAmount?: number | null;
  toCurrency?: string | null;
  secondPart?: { accountId: string; amount: number } | null;
}

export interface OpeningBody {
  id?: string;
  accountId: string;
  currency: string;
  amount: number;
  usdValue?: number;
  date: string;
}

export interface OffsetBody {
  id?: string;
  personName: string;
  currency: string;
}

export interface SplitChangesBody {
  transaction?: Record<string, unknown>;
  add?: (ShareBody & { id: string })[];
  update?: { debtId: string; personName?: string; amount?: number }[];
  remove?: string[];
}

type Operation = Omit<
  typeof mockTransactionResponse,
  | 'type'
  | 'settlementId'
  | 'description'
  | 'paymentSibling'
  | 'toAccountId'
  | 'toAmount'
  | 'toCurrency'
  | 'debtId'
> & {
  type: string;
  description: string | null;
  paymentSibling: { id: string; accountId: string; amount: number } | null;
  toAccountId: string | null;
  toAmount: number | null;
  toCurrency: string | null;
  debtId: string | null;
  settlementId?: string | null;
};

const rejected = (status: number, message: string) => HttpResponse.json({ message }, { status });

function toOperation(body: OperationBody): Operation {
  const { secondPart, ...row } = body;
  return {
    ...mockTransactionResponse,
    ...row,
    netAmount: row.amount,
    description: row.description ?? null,
    toAccountId: row.toAccountId ?? null,
    toAmount: row.toAmount ?? null,
    toCurrency: row.toCurrency ?? null,
    debtId: null,
    paymentSibling: secondPart ? { id: `${row.id}-2`, ...secondPart } : null,
  };
}

/**
 * Сервер операций, выдачи Долга и раздельного расхода по контракту: один id — одна запись любого
 * вида, пишет всё или ничего и умеет потерять ответ на уже записанное.
 */
export function createDebtLedger() {
  const expenses = new Map<string, Operation>();
  const debts = new Map<string, MockDebtResponse>();
  const settlements = new Map<
    string,
    { transaction: Operation | null; debts: MockDebtResponse[] }
  >();
  const bodies = {
    operation: [] as OperationBody[],
    split: [] as SplitBody[],
    issue: [] as IssueBody[],
    edit: [] as SplitChangesBody[],
    opening: [] as OpeningBody[],
    settle: [] as CloseAllBody[],
    offset: [] as OffsetBody[],
  };
  let outage: { when: 'before' | 'after'; kind?: keyof typeof bodies } | null = null;
  let refusal: { status: number; message: string } | null = null;

  /** Обрыв `before` — запрос не дошёл, `after` — записан, но ответ потерян. */
  function respond(kind: keyof typeof bodies, write: () => Response) {
    if (refusal) {
      const { status, message } = refusal;
      refusal = null;
      return rejected(status, message);
    }
    const lost = outage && (outage.kind ?? kind) === kind ? outage.when : null;
    if (lost) outage = null;
    if (lost === 'before') return HttpResponse.error();
    const response = write();
    return lost === 'after' ? HttpResponse.error() : response;
  }

  function makeDebt(over: Partial<MockDebtResponse> & { id: string }): MockDebtResponse {
    return {
      userId: 'test-user-1',
      name: '',
      totalAmount: 0,
      remainingAmount: 0,
      monthlyPayment: null,
      nextPaymentDate: null,
      createdAt: '',
      debtType: 'given',
      personName: '',
      accountId: '',
      transactionId: null,
      closeTransactionId: null,
      isClosed: false,
      currency: 'UZS',
      sourceTransactionId: null,
      description: null,
      closedAt: null,
      forgivenAmount: 0,
      isPrivate: false,
      feeAmount: 0,
      ...over,
    };
  }

  function addShare(expense: Operation, share: ShareBody, id: string) {
    debts.set(
      id,
      makeDebt({
        id,
        name: share.name ?? `Долг от ${share.personName}`,
        personName: share.personName,
        totalAmount: share.amount,
        remainingAmount: share.amount,
        accountId: expense.accountId,
        currency: expense.currency,
        createdAt: expense.date,
        sourceTransactionId: expense.id,
      }),
    );
  }

  const sharesOf = (id: string) => [...debts.values()].filter((d) => d.sourceTransactionId === id);
  const totalOf = (o: Pick<Operation, 'amount' | 'paymentSibling'>) =>
    o.amount + (o.paymentSibling?.amount ?? 0);
  const splitResponse = (expense: Operation, status: number) =>
    HttpResponse.json({ transaction: expense, debts: sharesOf(expense.id) }, { status });

  const isTaken = (id: string) => settlements.has(id) || debts.has(id) || expenses.has(id);

  /** Под этим id — запись другого вида. */
  function takenBy(id: string) {
    const debt = debts.get(id);
    const settlement = settlements.get(id);
    const recorded = {
      transaction: settlement?.transaction ?? expenses.get(id) ?? null,
      debts: settlement?.debts ?? (debt ? [debt] : sharesOf(id)),
      settlementId: settlement ? id : null,
    };
    const message = 'Эта запись уже сделана в другом виде';
    return HttpResponse.json(
      { statusCode: 409, code: 'ALREADY_RECORDED', message, recorded },
      { status: 409 },
    );
  }

  const handlers = [
    http.get('*/api/transactions/:id', ({ params }) => {
      const known = expenses.get(params.id as string);
      return known ? HttpResponse.json(known) : rejected(404, 'Операция не найдена');
    }),

    http.post('*/api/transactions', async ({ request }) => {
      const body = (await request.json()) as OperationBody;
      bodies.operation.push(body);
      return respond('operation', () => {
        if (settlements.has(body.id) || debts.has(body.id) || sharesOf(body.id).length > 0) {
          return takenBy(body.id);
        }
        if (!expenses.has(body.id)) expenses.set(body.id, toOperation(body));
        return HttpResponse.json(expenses.get(body.id), { status: 201 });
      });
    }),

    http.post('*/api/debts/split', async ({ request }) => {
      const body = (await request.json()) as SplitBody;
      bodies.split.push(body);
      return respond('split', () => {
        const { transaction, participants } = body;
        const known = expenses.get(transaction.id);
        if (
          settlements.has(transaction.id) ||
          debts.has(transaction.id) ||
          (known && known.type !== 'expense')
        ) {
          return takenBy(transaction.id);
        }
        if (known && sharesOf(known.id).length === 0 && participants.length > 0) {
          return takenBy(known.id);
        }
        if (known) return splitResponse(known, 201);

        const expense = toOperation({ ...transaction, type: 'expense' });
        const shared = participants.reduce((sum, p) => sum + p.amount, 0);
        if (shared > totalOf(expense) + 0.001)
          return rejected(400, 'Доли участников больше суммы расхода');

        expenses.set(expense.id, expense);
        participants.forEach((p, i) => addShare(expense, p, `${expense.id}-debt-${i}`));
        return splitResponse(expense, 201);
      });
    }),

    http.patch('*/api/debts/split/:transactionId', async ({ request, params }) => {
      const body = (await request.json()) as SplitChangesBody;
      bodies.edit.push(body);
      return respond('edit', () => {
        const id = params.transactionId as string;
        const expense =
          expenses.get(id) ?? toOperation({ ...mockTransactionResponse, id } as never);
        const { secondPart, ...changes } = body.transaction ?? {};
        const next = { ...expense, ...changes } as Operation;
        if (secondPart !== undefined) {
          const part = secondPart as OperationBody['secondPart'];
          next.paymentSibling = part ? { id: `${id}-2`, ...part } : null;
        }
        const added = (body.add ?? []).reduce((sum, p) => sum + p.amount, 0);
        const kept = sharesOf(id).reduce((sum, d) => sum + d.totalAmount, 0);
        if (body.add?.length && added + kept > totalOf(next) + 0.001) {
          return rejected(400, 'Доли участников больше суммы расхода');
        }
        for (const id of body.remove ?? []) debts.delete(id);
        for (const { debtId, personName, amount } of body.update ?? []) {
          const debt = debts.get(debtId);
          if (!debt) return rejected(404, 'Долг не найден');
          if (personName) debt.personName = personName;
          if (amount !== undefined) debt.totalAmount = debt.remainingAmount = amount;
        }
        for (const share of body.add ?? []) addShare(next, share, share.id);
        expenses.set(next.id, next);
        return splitResponse(next, 200);
      });
    }),

    http.post('*/api/debts/issue', async ({ request }) => {
      const body = (await request.json()) as IssueBody;
      bodies.issue.push(body);
      return respond('issue', () => {
        if (!debts.has(body.id)) {
          if (expenses.has(body.id) || settlements.has(body.id)) return takenBy(body.id);
          const isGiven = body.debtType === 'given';
          if (body.transactionId) {
            const operation = toOperation({
              id: body.transactionId,
              accountId: body.accountId!,
              categoryId: isGiven ? 'debt_given' : 'debt_taken',
              type: isGiven ? 'expense' : 'income',
              amount: body.amount,
              currency: body.currency,
              date: body.date,
              description: body.description ?? null,
            });
            expenses.set(operation.id, { ...operation, isDebtRelated: true, debtId: body.id });
          }
          debts.set(
            body.id,
            makeDebt({
              id: body.id,
              name: body.name ?? `Долг ${isGiven ? 'от' : 'для'} ${body.personName}`,
              debtType: body.debtType,
              personName: body.personName,
              totalAmount: body.amount,
              remainingAmount: body.amount,
              currency: body.currency,
              accountId: body.accountId ?? '',
              createdAt: body.date,
              description: body.description ?? null,
              transactionId: body.transactionId ?? null,
              feeAmount: body.feeAmount ?? 0,
              isPrivate: body.isPrivate ?? false,
              nextPaymentDate: body.nextPaymentDate
                ? new Date(body.nextPaymentDate).toISOString()
                : null,
            }),
          );
        }
        const debt = debts.get(body.id)!;
        const transaction = debt.transactionId ? expenses.get(debt.transactionId) : null;
        return HttpResponse.json({ debt, transaction }, { status: 201 });
      });
    }),

    http.post('*/api/transactions/opening-position', async ({ request }) => {
      const body = (await request.json()) as OpeningBody;
      bodies.opening.push(body);
      return respond('opening', () => {
        // Без id сервер придумывает свой и повтора не узнаёт.
        const id = body.id ?? crypto.randomUUID();
        const known = expenses.get(id);
        if (settlements.has(id) || debts.has(id) || (known && known.type !== 'adjustment')) {
          return takenBy(id);
        }
        const { usdValue, ...row } = body;
        const opening = toOperation({
          ...row,
          id,
          categoryId: 'balance_adjustment',
          type: 'adjustment',
        });
        if (!known) expenses.set(id, { ...opening, usdValue: usdValue ?? null } as Operation);
        return HttpResponse.json(expenses.get(id), { status: 201 });
      });
    }),

    http.post('*/api/debts/close-all', async ({ request }) => {
      const body = (await request.json()) as CloseAllBody;
      bodies.settle.push(body);
      return respond('settle', () => {
        const id = body.id ?? crypto.randomUUID();
        if (isTaken(id)) return takenBy(id);
        const open = body.debtIds.flatMap(
          (debtId) => debts.get(debtId) ?? findMockDebt(debtId) ?? [],
        );
        const settled = settleMockDebts(open, body);
        for (const debt of settled) debts.set(debt.id, debt);
        const before = open.reduce((sum, debt) => sum + debt.remainingAmount, 0);
        const transaction = {
          ...toOperation({
            id: `${id}-payment`,
            accountId: body.accountId,
            categoryId: 'debt_returned',
            type: open[0]?.debtType === 'taken' ? 'expense' : 'income',
            amount: body.paymentAmount ?? before,
            currency: open[0]?.currency ?? 'UZS',
            date: body.date ?? new Date().toISOString(),
          }),
          isDebtRelated: true,
          settlementId: id,
        };
        settlements.set(id, { transaction, debts: settled });
        return HttpResponse.json(
          closeAllResultResponse({
            settlementId: id,
            debts: settled,
            paymentTransactionIds: [transaction.id],
          }),
        );
      });
    }),

    http.post('*/api/debts/offset', async ({ request }) => {
      const body = (await request.json()) as OffsetBody;
      bodies.offset.push(body);
      return respond('offset', () => {
        const id = body.id ?? crypto.randomUUID();
        if (isTaken(id)) return takenBy(id);
        const { personName, currency } = body;
        const touched = [...debts.values()].filter((debt) => debt.personName === personName);
        settlements.set(id, { transaction: null, debts: touched });
        return HttpResponse.json({ personName, currency, offsetAmount: 0, debts: touched });
      });
    }),
  ];

  return {
    handlers,
    expenses,
    debts,
    settlements,
    bodies,
    /** Оборвать следующий запрос: `after` — сервер успел записать. */
    dropNext: (when: 'before' | 'after', kind?: keyof typeof bodies) => (outage = { when, kind }),
    refuseNext: (status: number, message: string) => (refusal = { status, message }),
  };
}
