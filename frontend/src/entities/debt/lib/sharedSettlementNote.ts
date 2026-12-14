import type { Debt } from '@/shared/api/database.types';

/** «Вернул всё» по нескольким долгам и зачёт — один расчёт, и отмена снимает его целиком. */
export const SHARED_SETTLEMENT_NOTE =
  'Если долг закрывали вместе с другими — одним платежом по нескольким долгам или зачётом, — вернутся и они.';

/** Был ли по долгу хоть какой-то расчёт — судим по самому долгу, записи для этого не нужны. */
export function debtHasSettlements(debt: Debt): boolean {
  return debt.is_closed || debt.remaining_amount < debt.total_amount || debt.forgiven_amount > 0;
}
