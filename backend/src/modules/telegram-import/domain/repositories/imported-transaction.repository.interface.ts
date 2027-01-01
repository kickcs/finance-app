import type { EntityManager } from 'typeorm';
import type { CardNotification } from '../divergence';
import { type ImportedTransaction } from '../models';

export const IMPORTED_TRANSACTION_REPOSITORY = Symbol('IMPORTED_TRANSACTION_REPOSITORY');

export interface InboxItem extends ImportedTransaction {
  suggestedAccountId: string | null;
  /** Категория, которую пользователь выбирал для этого мерчанта ≥3 раз (самая частая) */
  suggestedCategoryId: string | null;
  isCashWithdrawal: boolean;
  /** Счёт, на который записали последнее снятие наличных в той же валюте */
  suggestedToAccountId: string | null;
}

export interface ImportedTransactionCreate {
  userId: string;
  rawText: string;
  type: ImportedTransaction['type'];
  amount: number | null;
  currency: string;
  merchant: string | null;
  cardMask: string | null;
  occurredAt: Date | null;
  balanceAfter: number | null;
  dedupHash: string;
  /** По умолчанию 'pending'. 'dismissed' для reversal — запись только для дедупа, не в инбоксе */
  status?: ImportedTransaction['status'];
}

export interface IImportedTransactionRepository {
  /** Возвращает null при конфликте dedup (user_id, dedup_hash) */
  insertIfNew(data: ImportedTransactionCreate): Promise<ImportedTransaction | null>;
  findById(id: string): Promise<ImportedTransaction | null>;
  findPendingWithSuggestions(userId: string): Promise<InboxItem[]>;
  /** Разобранные уведомления карт не раньше `since`, а неподтверждённые — за всё время. */
  findCardNotifications(
    userId: string,
    since: Date,
    manager?: EntityManager,
  ): Promise<CardNotification[]>;
  countPending(userId: string): Promise<number>;
  markConfirmed(id: string, transactionId: string): Promise<void>;
  markDismissed(id: string): Promise<void>;
  /** Последний pending-расход по карте до occurredAt (для уменьшения при отмене операции) */
  findLatestPendingExpenseByCard(
    userId: string,
    cardMask: string,
    before: Date,
  ): Promise<ImportedTransaction | null>;
  /** Уменьшить сумму импортированной операции на delta (не ниже 0) */
  decreaseAmount(id: string, delta: number): Promise<void>;
  /** Встречное pending-сообщение для перевода: противоположный тип, та же сумма, ±15 мин, карта замаплена на counterAccountId */
  findTransferCounterpart(params: {
    userId: string;
    oppositeType: 'expense' | 'income';
    amount: number;
    occurredAt: Date;
    counterAccountId: string;
    excludeId: string;
  }): Promise<ImportedTransaction | null>;
}
