import type { Debt } from '@/entities/debt';

/**
 * Счёт для расчёта без вопросов: счёт долгов, если он у них один и ещё жив, иначе
 * основной из профиля, иначе первый по порядку.
 */
export function pickSettleAccountId(
  debts: readonly Debt[],
  accounts: readonly { id: string }[],
  defaultAccountId: string | null,
): string | null {
  const exists = (id: string | null | undefined): id is string =>
    !!id && accounts.some((a) => a.id === id);
  const linked = new Set(debts.map((d) => d.account_id).filter(exists));
  if (linked.size === 1) return [...linked][0];
  if (exists(defaultAccountId)) return defaultAccountId;
  return accounts[0]?.id ?? null;
}
