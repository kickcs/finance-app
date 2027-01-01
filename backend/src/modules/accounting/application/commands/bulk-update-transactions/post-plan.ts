import type { Transaction } from '../../../domain/aggregates/transaction';
import { TRANSFER_CATEGORY_ID } from '../../../domain/constants/default-categories';
import { snapshotRow } from '../../bulk/bulk-row-state';
import type { BulkUndoRow } from '../../bulk/bulk-undo.token';
import type { Posting } from '../../posting';
import type { BulkItem, BulkPlan, BulkWrite } from './bulk-plan';

/** Проводит план; удаление отменить нельзя, поэтому строк отмены у него нет. */
export function postPlan(plan: BulkPlan, items: BulkItem[], posting: Posting): BulkUndoRow[] {
  const byId = new Map<string, Transaction>(
    items.flatMap((item) => item.rows.map((row) => [row.id, row] as const)),
  );
  const undoRows: BulkUndoRow[] = [];

  for (const write of plan.writes) {
    const transaction = byId.get(write.id)!;
    if (write.kind === 'delete') {
      posting.remove(transaction);
      continue;
    }

    const before = snapshotRow(transaction);
    const usdValue = transaction.usdValue;
    posting.edit(transaction, () => {
      applyWrite(transaction, write);
    });
    undoRows.push({ id: transaction.id, before, after: snapshotRow(transaction), usdValue });
  }
  return undoRows;
}

function applyWrite(transaction: Transaction, write: Exclude<BulkWrite, { kind: 'delete' }>): void {
  if (write.kind === 'update') {
    transaction.update(write.changes);
    return;
  }
  // Из пары строка выходит до правки: агрегат не даёт части пары стать переводом.
  transaction.leavePaymentGroup();
  transaction.update({
    type: 'transfer',
    categoryId: TRANSFER_CATEGORY_ID,
    isDebtRelated: false,
    toAccountId: write.toAccountId,
    toAmount: write.toAmount,
    toCurrency: write.toCurrency,
  });
}
