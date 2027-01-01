import type { EntityManager } from 'typeorm';

export interface PaymentSecondPart {
  accountId: string;
  amount: number;
}

export interface CreateTransactionData {
  /** Id от клиента: повтор с ним же возвращает первую запись, а не пишет вторую. */
  id?: string;
  userId: string;
  accountId: string;
  categoryId: string;
  amount: number;
  currency: string;
  type: 'income' | 'expense' | 'transfer';
  date: Date;
  description?: string;
  isDebtRelated?: boolean;
  toAccountId?: string;
  toAmount?: number;
  toCurrency?: string;
  debtId?: string;
  feeAmount?: number;
  isInformational?: boolean;
  /** Вторая часть оплаты с другого счёта; `accountId` и `amount` — первая. */
  secondPart?: PaymentSecondPart;
  /** Общий id записей одного расчёта по долгу. */
  settlementId?: string;
}

export class CreateTransactionCommand {
  constructor(
    public readonly data: CreateTransactionData,
    /** Транзакция БД вызывающего: операция пишется в ней и откатывается вместе с ней. */
    public readonly manager?: EntityManager,
  ) {}
}
