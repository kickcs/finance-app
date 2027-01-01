import { http, HttpResponse } from 'msw';
import type { MockDebtResponse } from './handlers/debts';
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
  type: 'income' | 'expense' | 'transfer';
  date: string;
  description?: string | null;
  toAccountId?: string | null;
  toAmount?: number | null;
  toCurrency?: string | null;
  secondPart?: { accountId: string; amount: number } | null;
}

export interface SplitChangesBody {
  transaction?: Record<string, unknown>;
  add?: (ShareBody & { id: string })[];
  update?: { debtId: string; personName?: string; amount?: number }[];
  remove?: string[];
}

type Operation = Omit<
  typeof mockTransactionResponse,
  'type' | 'description' | 'paymentSibling' | 'toAccountId' | 'toAmount' | 'toCurrency' | 'debtId'
> & {
  type: string;
  description: string | null;
  paymentSibling: { id: string; accountId: string; amount: number } | null;
  toAccountId: string | null;
  toAmount: number | null;
  toCurrency: string | null;
  debtId: string | null;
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
  const bodies = {
    operation: [] as OperationBody[],
    split: [] as SplitBody[],
    issue: [] as IssueBody[],
    edit: [] as SplitChangesBody[],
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

  /** Под этим id — запись другого вида. */
  function takenBy(id: string) {
    const debt = debts.get(id);
    const recorded = {
      transaction: expenses.get(id) ?? null,
      debts: debt ? [debt] : sharesOf(id),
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
        if (debts.has(body.id) || sharesOf(body.id).length > 0) return takenBy(body.id);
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
        if (debts.has(transaction.id) || (known && known.type !== 'expense')) {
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
          if (expenses.has(body.id)) return takenBy(body.id);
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
  ];

  return {
    handlers,
    expenses,
    debts,
    bodies,
    /** Оборвать следующий запрос: `after` — сервер успел записать. */
    dropNext: (when: 'before' | 'after', kind?: keyof typeof bodies) => (outage = { when, kind }),
    refuseNext: (status: number, message: string) => (refusal = { status, message }),
  };
}
