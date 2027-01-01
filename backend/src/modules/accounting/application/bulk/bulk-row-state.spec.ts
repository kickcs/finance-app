import { snapshotRow, sameRowState } from './bulk-row-state';
import type { BulkUndoRowState } from './bulk-undo.token';
import { Transaction } from '../../domain/aggregates/transaction';

describe('snapshotRow / sameRowState', () => {
  it('снимок строки равен сам себе и отличается при смене любого поля', () => {
    const transaction = Transaction.createExpense(
      't1',
      'user',
      'acc-a',
      'groceries',
      60,
      'UZS',
      new Date('2026-10-15T12:00:00Z'),
      'Покупка',
    );

    const state = snapshotRow(transaction);

    expect(state).toMatchObject({
      categoryId: 'groceries',
      accountId: 'acc-a',
      amount: 60,
      currency: 'UZS',
      description: 'Покупка',
      type: 'expense',
      paymentGroupId: null,
      isDebtRelated: false,
    });
    expect(sameRowState(state, snapshotRow(transaction))).toBe(true);
    for (const key of Object.keys(state) as (keyof BulkUndoRowState)[]) {
      const changed = { ...state, [key]: state[key] === 'x' ? 'y' : 'x' };
      expect(sameRowState(state, changed as BulkUndoRowState)).toBe(false);
    }
  });
});
