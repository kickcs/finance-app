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
}

export interface SplitChangesBody {
  transaction?: Record<string, unknown>;
  add?: (ShareBody & { id: string })[];
  update?: { debtId: string; personName?: string; amount?: number }[];
  remove?: string[];
}

type Expense = Omit<typeof mockTransactionResponse, 'description' | 'paymentSibling'> & {
  description: string | null;
  paymentSibling: { id: string; accountId: string; amount: number } | null;
};

const rejected = (status: number, message: string) => HttpResponse.json({ message }, { status });

/**
 * Сервер выдачи Долга и раздельного расхода по контракту: узнаёт повтор по id, пишет всё или ничего
 * и умеет потерять ответ на уже записанное.
 */
export function createDebtLedger() {
  const expenses = new Map<string, Expense>();
  const debts = new Map<string, MockDebtResponse>();
  const bodies = {
    split: [] as SplitBody[],
    issue: [] as IssueBody[],
    edit: [] as SplitChangesBody[],
  };
  let outage: 'before' | 'after' | null = null;
  let refusal: { status: number; message: string } | null = null;

  /** Обрыв `before` — запрос не дошёл, `after` — записан, но ответ потерян. */
  function respond(write: () => Response) {
    if (refusal) {
      const { status, message } = refusal;
      refusal = null;
      return rejected(status, message);
    }
    const lost = outage;
    outage = null;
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

  function addShare(expense: Expense, share: ShareBody, id: string) {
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
  const splitResponse = (expense: Expense, status: number) =>
    HttpResponse.json({ transaction: expense, debts: sharesOf(expense.id) }, { status });

  const handlers = [
    http.post('*/api/debts/split', async ({ request }) => {
      const body = (await request.json()) as SplitBody;
      bodies.split.push(body);
      return respond(() => {
        const { transaction, participants } = body;
        const known = expenses.get(transaction.id);
        if (known && sharesOf(known.id).length === 0 && participants.length > 0) {
          return rejected(409, 'Операция уже записана без участников');
        }
        if (known) return splitResponse(known, 201);

        const total = transaction.amount + (transaction.secondPart?.amount ?? 0);
        const shared = participants.reduce((sum, p) => sum + p.amount, 0);
        if (shared > total + 0.001) return rejected(400, 'Доли участников больше расхода');

        const expense: Expense = {
          ...mockTransactionResponse,
          id: transaction.id,
          accountId: transaction.accountId,
          categoryId: transaction.categoryId,
          amount: transaction.amount,
          netAmount: transaction.amount,
          currency: transaction.currency,
          date: transaction.date,
          description: transaction.description ?? null,
          paymentSibling: transaction.secondPart
            ? { id: `${transaction.id}-2`, ...transaction.secondPart }
            : null,
        };
        expenses.set(expense.id, expense);
        participants.forEach((p, i) => addShare(expense, p, `${expense.id}-debt-${i}`));
        return splitResponse(expense, 201);
      });
    }),

    http.patch('*/api/debts/split/:transactionId', async ({ request, params }) => {
      const body = (await request.json()) as SplitChangesBody;
      bodies.edit.push(body);
      return respond(() => {
        const expense = expenses.get(params.transactionId as string) ?? {
          ...mockTransactionResponse,
          id: params.transactionId as string,
        };
        for (const id of body.remove ?? []) debts.delete(id);
        for (const { debtId, personName, amount } of body.update ?? []) {
          const debt = debts.get(debtId);
          if (!debt) return rejected(404, 'Долг не найден');
          if (personName) debt.personName = personName;
          if (amount !== undefined) debt.totalAmount = debt.remainingAmount = amount;
        }
        for (const share of body.add ?? []) addShare(expense, share, share.id);
        const next = { ...expense, ...body.transaction } as Expense;
        expenses.set(next.id, next);
        return splitResponse(next, 200);
      });
    }),

    http.post('*/api/debts/issue', async ({ request }) => {
      const body = (await request.json()) as IssueBody;
      bodies.issue.push(body);
      return respond(() => {
        if (!debts.has(body.id)) {
          const isGiven = body.debtType === 'given';
          if (body.transactionId) {
            expenses.set(body.transactionId, {
              ...mockTransactionResponse,
              id: body.transactionId,
              accountId: body.accountId!,
              categoryId: isGiven ? 'debt_given' : 'debt_taken',
              type: isGiven ? 'expense' : 'income',
              amount: body.amount,
              netAmount: body.amount,
              currency: body.currency,
              date: body.date,
              isDebtRelated: true,
              description: body.description ?? null,
            });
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
    dropNext: (when: 'before' | 'after') => (outage = when),
    refuseNext: (status: number, message: string) => (refusal = { status, message }),
  };
}
