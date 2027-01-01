import type { User } from '@/shared/api/composables/useAuth';

export type ImportedTransactionType = 'expense' | 'income';
export type ImportedTransactionStatus = 'pending' | 'confirmed' | 'dismissed';

export interface ImportedTransaction {
  id: string;
  type: ImportedTransactionType;
  amount: number | null; // null, если банк прислал сообщение без распознаваемой суммы
  currency: string;
  merchant: string | null;
  card_mask: string;
  occurred_at: string | null; // ISO, null when backend has no parsed date
  balance_after: number | null;
  status: ImportedTransactionStatus;
  transaction_id: string | null;
  suggested_account_id: string | null;
  suggested_category_id: string | null;
  /** Снятие в банкомате: записывается переводом на счёт наличных. */
  is_cash_withdrawal: boolean;
  /** Счёт, на который записали прошлое снятие наличных. */
  suggested_to_account_id: string | null;
  created_at: string;
}

export interface TelegramLinkStatus {
  linked: boolean;
  telegram_username: string | null;
}

export interface TelegramCard {
  card_mask: string;
  account_id: string | null;
  last_seen_at: string | null;
}

/** Расхождение остатков карты (см. GLOSSARY). */
export interface Divergence {
  account_id: string;
  card_mask: string;
  currency: string;
  bank_balance: number;
  /** Вместе с неподтверждёнными импортами. */
  app_balance: number;
  /** Банк минус приложение. */
  difference: number;
  pending_count: number;
  /** `null` — за весь срок сверки остатки не сходились. */
  last_matched_at: string | null;
  diverged_at: string;
  diverged_merchant: string | null;
}

export type TmaAuthResponse = { linked: false } | { linked: true; accessToken: string; user: User };
