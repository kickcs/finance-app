import type { EntityManager } from 'typeorm';
import type { PaymentSecondPart } from '../create-transaction/create-transaction.command';

export class UpdateTransactionCommand {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly data: {
      accountId?: string;
      categoryId?: string;
      amount?: number;
      currency?: string;
      type?: string;
      description?: string;
      date?: Date;
      isDebtRelated?: boolean;
      debtId?: string | null;
      toAccountId?: string | null;
      toAmount?: number | null;
      toCurrency?: string | null;
      /** Объект — задать вторую часть оплаты, `null` — убрать, нет поля — не трогать. */
      secondPart?: PaymentSecondPart | null;
    },
    /** Команда от самого Долга: он меняет себя сам, запись — без проверок и без ответной правки. */
    public readonly skipDebtCheck = false,
    /** Внешняя транзакция БД: всё читается и пишется через неё, своя не открывается. */
    public readonly manager?: EntityManager,
  ) {}
}
