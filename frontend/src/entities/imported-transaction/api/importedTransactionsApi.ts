import { http } from '@/shared/api/http';
import { importRecordKey } from '../model/importRecordKey';
import {
  transformTransaction,
  type TransactionResponse,
} from '@/entities/transaction/api/transactionsApi';
import type { Transaction } from '@/shared/api/database.types';
import type {
  Divergence,
  ImportedTransaction,
  TelegramCard,
  TelegramLinkStatus,
  TmaAuthResponse,
} from '../model/types';

interface ImportedTransactionResponse {
  id: string;
  type: ImportedTransaction['type'];
  amount: number | null;
  currency: string;
  merchant: string | null;
  cardMask: string;
  occurredAt: string | null;
  balanceAfter: number | null;
  status: ImportedTransaction['status'];
  transactionId: string | null;
  suggestedAccountId: string | null;
  suggestedCategoryId: string | null;
  isCashWithdrawal?: boolean;
  suggestedToAccountId?: string | null;
  createdAt: string;
}

interface DivergenceResponse {
  accountId: string;
  cardMask: string;
  currency: string;
  bankBalance: number;
  appBalance: number;
  difference: number;
  pendingCount: number;
  lastMatchedAt: string | null;
  divergedAt: string;
  divergedMerchant: string | null;
}

function transformDivergence(item: DivergenceResponse): Divergence {
  return {
    account_id: item.accountId,
    card_mask: item.cardMask,
    currency: item.currency,
    bank_balance: item.bankBalance,
    app_balance: item.appBalance,
    difference: item.difference,
    pending_count: item.pendingCount,
    last_matched_at: item.lastMatchedAt,
    diverged_at: item.divergedAt,
    diverged_merchant: item.divergedMerchant,
  };
}

function transformImported(item: ImportedTransactionResponse): ImportedTransaction {
  return {
    id: item.id,
    type: item.type,
    amount: item.amount === null ? null : Number(item.amount),
    currency: item.currency,
    merchant: item.merchant,
    card_mask: item.cardMask,
    occurred_at: item.occurredAt,
    balance_after: item.balanceAfter === null ? null : Number(item.balanceAfter),
    status: item.status,
    transaction_id: item.transactionId,
    suggested_account_id: item.suggestedAccountId,
    // ?? — защита от бэкенда без этих полей (деплой фронта раньше бэка)
    suggested_category_id: item.suggestedCategoryId ?? null,
    is_cash_withdrawal: item.isCashWithdrawal ?? false,
    suggested_to_account_id: item.suggestedToAccountId ?? null,
    created_at: item.createdAt,
  };
}

const hiddenDifferencePath = (cardMask: string) =>
  `/telegram-import/cards/${encodeURIComponent(cardMask)}/hidden-difference`;

export const importedTransactionsApi = {
  async getInbox(): Promise<{ items: ImportedTransaction[]; count: number }> {
    const data = await http.get<{ items: ImportedTransactionResponse[]; count: number }>(
      '/telegram-import/inbox',
    );
    return { items: data.items.map(transformImported), count: data.count };
  },

  async confirm(
    id: string,
    payload: { transactionId: string; accountId: string; toAccountId?: string },
  ): Promise<{ success: boolean; counterpartId: string | null }> {
    const result = await http.post<{ success: boolean; counterpartId: string | null }>(
      `/telegram-import/inbox/${id}/confirm`,
      payload,
    );
    importRecordKey(id).value = null;
    return result;
  },

  async dismiss(id: string): Promise<{ success: boolean }> {
    const result = await http.post<{ success: boolean }>(`/telegram-import/inbox/${id}/dismiss`);
    importRecordKey(id).value = null;
    return result;
  },

  async getLinkStatus(): Promise<TelegramLinkStatus> {
    const data = await http.get<{ linked: boolean; telegramUsername: string | null }>(
      '/telegram-import/link',
    );
    return { linked: data.linked, telegram_username: data.telegramUsername };
  },

  async createLinkToken(): Promise<{ deepLink: string }> {
    return http.post<{ deepLink: string }>('/telegram-import/link-token');
  },

  async unlink(): Promise<{ success: boolean }> {
    return http.delete('/telegram-import/link');
  },

  async getCards(): Promise<TelegramCard[]> {
    const data = await http.get<{
      cards: Array<{ cardMask: string; accountId: string | null; lastSeenAt: string | null }>;
    }>('/telegram-import/cards');
    return data.cards.map((c) => ({
      card_mask: c.cardMask,
      account_id: c.accountId,
      last_seen_at: c.lastSeenAt,
    }));
  },

  async setCardAccount(cardMask: string, accountId: string): Promise<{ success: boolean }> {
    return http.put(`/telegram-import/cards/${encodeURIComponent(cardMask)}`, { accountId });
  },

  async deleteCardMapping(cardMask: string): Promise<{ success: boolean }> {
    return http.delete(`/telegram-import/cards/${encodeURIComponent(cardMask)}`);
  },

  async getDivergences(): Promise<Divergence[]> {
    const data = await http.get<{ items: DivergenceResponse[] }>('/telegram-import/divergences');
    return data.items.map(transformDivergence);
  },

  async hideDivergence(cardMask: string, difference: number): Promise<void> {
    await http.put(hiddenDifferencePath(cardMask), { difference });
  },

  async showDivergence(cardMask: string): Promise<void> {
    await http.put(hiddenDifferencePath(cardMask), { difference: null });
  },

  /** Отдаёт записанную корректировку. */
  async alignBalance(
    cardMask: string,
    payload: { id: string; difference: number },
  ): Promise<Transaction> {
    const data = await http.post<TransactionResponse>(
      `/telegram-import/cards/${encodeURIComponent(cardMask)}/align`,
      payload,
    );
    return transformTransaction(data);
  },

  async tmaAuth(initData: string): Promise<TmaAuthResponse> {
    return http.post<TmaAuthResponse>(
      '/telegram-import/tma-auth',
      { initData },
      { skipAuth: true },
    );
  },

  async tmaLink(initData: string): Promise<{ success: boolean }> {
    return http.post<{ success: boolean }>('/telegram-import/tma-link', { initData });
  },
};
