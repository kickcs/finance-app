import { http, HttpError } from '@/shared/api/http';
import type { Debt, Transaction } from '@/shared/api/database.types';
import {
  transactionUpdatesToServer,
  transformTransaction,
  type TransactionResponse,
  type TransactionUpdates,
} from '@/entities/transaction/api/transactionsApi';
import type {
  DebtsPaginatedCursor,
  DebtsFilters,
  DebtDirection,
  DebtStatus,
  DebtUpdate,
  PaginatedDebtsResult,
} from '../model/types';
import type { RecordedEntry } from '../lib/recordedEntry';

// Response type from NestJS backend (camelCase)
interface DebtResponse {
  id: string;
  userId: string;
  name: string;
  totalAmount: number;
  remainingAmount: number;
  monthlyPayment: number | null;
  nextPaymentDate: string | null;
  createdAt: string;
  debtType: 'given' | 'taken';
  personName: string | null;
  accountId: string | null;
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
  feeTransactionId: string | null;
}

interface DebtGroupBackendResponse {
  personName: string;
  debtType: 'given' | 'taken';
  debts: DebtResponse[];
}

interface PaginatedDebtsBackendResponse {
  groups: DebtGroupBackendResponse[];
  totalSummary: {
    totalGiven: Record<string, number>;
    totalTaken: Record<string, number>;
  };
  nextCursor: { personName: string; debtType: string; createdAt: string } | null;
  hasMore: boolean;
  totalDebtsCount: number;
}

interface OffsetBackendResponse {
  personName: string;
  currency: string;
  offsetAmount: number;
  debts: DebtResponse[];
}

export interface OffsetResult {
  person_name: string;
  currency: string;
  offset_amount: number;
  debts: Debt[];
}

/** Отработка вместо денег: по счетам ничего не идёт, переплаты не бывает. */
export interface WorkOffInput {
  settle_with_work?: boolean;
  /** Что отработано — заметка в описание записей. */
  work_note?: string;
  /** Категория работы: с ней отработка видна в аналитике. */
  work_category_id?: string;
}

/** Что считает предпросмотр `close-all`: только долги и сумма, без счёта, переплаты и даты. */
export interface CloseAllPreviewInput extends Pick<WorkOffInput, 'settle_with_work'> {
  debt_ids: string[];
  /** Без суммы платится весь остаток после зачёта. */
  payment_amount?: number;
  forgive_remainder?: boolean;
}

/** Исполнение `close-all`: вход предпросмотра плюс счёт, переплата, дата и отработка. */
export interface CloseAllInput extends CloseAllPreviewInput, WorkOffInput {
  /** Счёт платежей и переплаты. */
  account_id: string;
  /** Обязательна для исполнения, если сумма больше остатка. */
  excess_category_id?: string;
  /** ISO-дата записей. По умолчанию — сейчас. */
  date?: string;
}

export interface CloseAllResult {
  /** Общий id всех записей расчёта: по нему расчёт отменяется целиком. */
  settlement_id: string;
  /** Все переданные долги после операции — в порядке запроса. */
  debts: Debt[];
  /** Записи платежей в порядке оплаты: без зачёта, переплаты и прощения. */
  payment_transaction_ids: string[];
}

interface CloseAllBackendResponse {
  settlementId: string;
  debts: DebtResponse[];
  paymentTransactionIds: string[];
}

/** Выдача Долга вместе с его операцией и комиссией. */
export interface IssueDebtInput {
  /** Id долга — он же ключ повтора. */
  id: string;
  /** Без операции деньги не двигаются. */
  transaction_id: string | null;
  debt_type: DebtDirection;
  person_name: string;
  amount: number;
  currency: string;
  account_id: string | null;
  date: string;
  name?: string;
  description?: string | null;
  is_private?: boolean;
  next_payment_date?: string | null;
  /** Сверх суммы, отдельным связанным расходом. */
  fee_amount?: number;
}

export interface SplitShareInput {
  person_name: string;
  amount: number;
  name?: string;
}

export interface SplitExpenseInput {
  transaction: {
    /** Id операции — он же ключ повтора. */
    id: string;
    account_id: string;
    category_id: string;
    /** При второй части — сумма первой. */
    amount: number;
    second_part?: { account_id: string; amount: number };
    currency: string;
    date: string;
    description: string | null;
  };
  participants: SplitShareInput[];
}

/** Разница, а не полный состав: кого здесь нет, тот не меняется. */
export interface SplitExpenseChanges {
  /** Id нового долга придумывает клиент — повтор по нему ничего не задвоит. */
  add?: (SplitShareInput & { id: string })[];
  update?: { debt_id: string; person_name?: string; amount?: number }[];
  remove?: string[];
}

export interface SplitExpenseResult {
  transaction: Transaction;
  debts: Debt[];
}

interface SplitExpenseBackendResponse {
  transaction: TransactionResponse;
  debts: DebtResponse[];
}

interface AlreadyRecordedBody {
  code?: string;
  recorded?: {
    transaction: TransactionResponse | null;
    debts: DebtResponse[];
    settlementId?: string | null;
  };
}

function transformSplitExpense(data: SplitExpenseBackendResponse): SplitExpenseResult {
  return {
    transaction: transformTransaction(data.transaction),
    debts: data.debts.map(transformDebt),
  };
}

function shareToServer(share: SplitShareInput) {
  return { personName: share.person_name, amount: share.amount, name: share.name };
}

function transformDebt(debt: DebtResponse): Debt {
  return {
    id: debt.id,
    user_id: debt.userId,
    name: debt.name,
    total_amount: debt.totalAmount,
    remaining_amount: debt.remainingAmount,
    monthly_payment: debt.monthlyPayment,
    next_payment_date: debt.nextPaymentDate,
    created_at: debt.createdAt,
    debt_type: debt.debtType,
    person_name: debt.personName,
    account_id: debt.accountId,
    transaction_id: debt.transactionId,
    close_transaction_id: debt.closeTransactionId,
    is_closed: debt.isClosed,
    currency: debt.currency,
    source_transaction_id: debt.sourceTransactionId,
    description: debt.description,
    closed_at: debt.closedAt,
    forgiven_amount: debt.forgivenAmount,
    is_private: debt.isPrivate,
    // Долги, созданные до появления комиссии, приезжают без поля
    fee_amount: debt.feeAmount ?? 0,
    fee_transaction_id: debt.feeTransactionId ?? null,
  };
}

/** Под id запроса уже лежит запись другого вида — сервер отдаёт её вместе с отказом. */
export function recordedUnderSameId(error: unknown): RecordedEntry | null {
  if (!(error instanceof HttpError) || error.status !== 409) return null;
  const { code, recorded } = (error.data ?? {}) as AlreadyRecordedBody;
  if (code !== 'ALREADY_RECORDED' || !recorded) return null;
  return {
    transaction: recorded.transaction && transformTransaction(recorded.transaction),
    debts: recorded.debts.map(transformDebt),
    settlement_id: recorded.settlementId ?? null,
  };
}

export const debtsApi = {
  /** Без статуса приезжают все долги, включая закрытые. */
  async getAll(status?: DebtStatus): Promise<Debt[]> {
    const data = await http.get<DebtResponse[]>('/debts', {
      params: status ? { status } : undefined,
    });
    return data.map(transformDebt);
  },

  async getPaginated(
    _userId: string,
    pageSize: number = 10,
    cursor?: DebtsPaginatedCursor,
    filters?: DebtsFilters,
  ): Promise<PaginatedDebtsResult> {
    const params: Record<string, string | number | boolean> = { pageSize };
    if (cursor) {
      params.cursorPersonName = cursor.personName;
      params.cursorDebtType = cursor.debtType;
      params.cursorCreatedAt = cursor.createdAt;
    }
    if (filters?.status) params.status = filters.status;
    if (filters?.currency) params.currency = filters.currency;
    if (filters?.personName) params.personName = filters.personName;

    const data = await http.get<PaginatedDebtsBackendResponse>('/debts/paginated', { params });

    return {
      groups: data.groups.map((g) => ({
        person_name: g.personName,
        debt_type: g.debtType,
        debts: g.debts.map(transformDebt),
      })),
      totalSummary: {
        totalGiven: data.totalSummary.totalGiven,
        totalTaken: data.totalSummary.totalTaken,
      },
      nextCursor: data.nextCursor,
      hasMore: data.hasMore,
      totalDebtsCount: data.totalDebtsCount,
    };
  },

  async getById(debtId: string): Promise<Debt | null> {
    try {
      const data = await http.get<DebtResponse>(`/debts/${debtId}`);
      return transformDebt(data);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },

  async issue(input: IssueDebtInput): Promise<RecordedEntry> {
    const data = await http.post<{ debt: DebtResponse; transaction: TransactionResponse | null }>(
      '/debts/issue',
      {
        id: input.id,
        transactionId: input.transaction_id ?? undefined,
        debtType: input.debt_type,
        personName: input.person_name,
        amount: input.amount,
        currency: input.currency,
        accountId: input.account_id ?? undefined,
        date: input.date,
        name: input.name,
        description: input.description,
        isPrivate: input.is_private,
        nextPaymentDate: input.next_payment_date,
        feeAmount: input.fee_amount,
      },
    );
    return {
      transaction: data.transaction && transformTransaction(data.transaction),
      debts: [transformDebt(data.debt)],
    };
  },

  async split({ transaction, participants }: SplitExpenseInput): Promise<SplitExpenseResult> {
    const data = await http.post<SplitExpenseBackendResponse>('/debts/split', {
      transaction: {
        id: transaction.id,
        accountId: transaction.account_id,
        categoryId: transaction.category_id,
        amount: transaction.amount,
        currency: transaction.currency,
        date: transaction.date,
        description: transaction.description,
        secondPart: transaction.second_part && {
          accountId: transaction.second_part.account_id,
          amount: transaction.second_part.amount,
        },
      },
      participants: participants.map(shareToServer),
    });
    return transformSplitExpense(data);
  },

  async editSplit(
    transactionId: string,
    { add, update, remove }: SplitExpenseChanges,
    transaction?: TransactionUpdates,
  ): Promise<SplitExpenseResult> {
    const data = await http.patch<SplitExpenseBackendResponse>(`/debts/split/${transactionId}`, {
      transaction: transaction && transactionUpdatesToServer(transaction),
      add: add?.map((share) => ({ id: share.id, ...shareToServer(share) })),
      update: update?.map((u) => ({
        debtId: u.debt_id,
        personName: u.person_name,
        amount: u.amount,
      })),
      remove,
    });
    return transformSplitExpense(data);
  },

  async update(id: string, updates: DebtUpdate): Promise<Debt> {
    // Build payload with only defined keys (keep null — needed to clear nullable fields via PATCH)
    const payload: Record<string, unknown> = {};
    if (updates.total_amount !== undefined) {
      payload.totalAmount = updates.total_amount;
      // Доля участника не станет больше расхода; остальным долгам флаг безразличен.
      payload.withinExpense = true;
    }
    if (updates.next_payment_date !== undefined)
      payload.nextPaymentDate = updates.next_payment_date;
    if (updates.debt_type !== undefined) payload.debtType = updates.debt_type;
    if (updates.person_name !== undefined) payload.personName = updates.person_name;
    if (updates.account_id !== undefined) payload.accountId = updates.account_id;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.is_private !== undefined) payload.isPrivate = updates.is_private;
    if (updates.created_at !== undefined) payload.createdAt = updates.created_at;
    if (updates.fee_amount !== undefined) payload.feeAmount = updates.fee_amount;

    const data = await http.patch<DebtResponse>(`/debts/${id}`, payload);
    return transformDebt(data);
  },

  /**
   * Взаимозачёт встречных долгов человека в одной валюте. Возвращает долги,
   * которых он коснулся, — их остатки уже пересчитаны сервером.
   */
  async offset(id: string, personName: string, currency: string): Promise<OffsetResult> {
    const data = await http.post<OffsetBackendResponse>('/debts/offset', {
      id,
      personName,
      currency,
    });
    return {
      person_name: data.personName,
      currency: data.currency,
      offset_amount: data.offsetAmount,
      debts: data.debts.map(transformDebt),
    };
  },

  /**
   * Расчёт по нескольким долгам одним запросом: при отказе не записано ничего,
   * а общий `settlement_id` позволяет отменить его целиком.
   */
  async closeAll(id: string, input: CloseAllInput): Promise<CloseAllResult> {
    const data = await http.post<CloseAllBackendResponse>('/debts/close-all', {
      id,
      debtIds: input.debt_ids,
      accountId: input.account_id,
      paymentAmount: input.payment_amount,
      forgiveRemainder: input.forgive_remainder,
      excessCategoryId: input.excess_category_id,
      date: input.date,
      settleWithWork: input.settle_with_work,
      workNote: input.work_note,
      workCategoryId: input.work_category_id,
    });
    return {
      settlement_id: data.settlementId,
      debts: data.debts.map(transformDebt),
      payment_transaction_ids: data.paymentTransactionIds,
    };
  },

  /** Отменяет закрытие: снимает транзакции закрытия и возвращает долг в активные. */
  async reopen(id: string): Promise<Debt> {
    const data = await http.post<DebtResponse>(`/debts/${id}/reopen`);
    return transformDebt(data);
  },

  /** Отменяет расчёт целиком — все его записи и их влияние на долги и счета. */
  async reverseSettlement(settlementId: string): Promise<void> {
    await http.post(`/debts/settlements/${settlementId}/reverse`);
  },

  async delete(id: string): Promise<void> {
    await http.delete(`/debts/${id}`);
  },
};
