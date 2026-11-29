import type { PortfolioPosition } from '@/entities/crypto';

export interface Holding {
  accountId: string;
  accountName: string;
  quantity: number;
  /** Доля количества, 0..1. */
  share: number;
  /** `null` — курса нет. */
  usdValue: number | null;
}

/** Разбивка количества по счетам — чтобы сверить с биржами и кошельками. */
export function holdingsOf(position: PortfolioPosition): Holding[] {
  const total = position.accounts.reduce((sum, a) => sum + Math.max(a.quantity, 0), 0);
  return position.accounts.map((a) => ({
    accountId: a.account_id,
    accountName: a.account_name,
    quantity: a.quantity,
    share: total > 0 ? Math.max(a.quantity, 0) / total : 0,
    usdValue: position.usd_rate === null ? null : a.quantity * position.usd_rate,
  }));
}
