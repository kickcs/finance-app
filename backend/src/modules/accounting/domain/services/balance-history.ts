import { roundToCurrency } from '../../../../shared/domain/value-objects';
import { balanceEffects, type BalanceAffectingRow } from './balance-effects';

export interface BalanceChange {
  at: Date;
  delta: number;
}

/** Остаток счёта в одной валюте: нынешний и на любой момент, покрытый операциями `rows`. */
export class BalanceHistory {
  private readonly changes: BalanceChange[];

  constructor(
    private readonly current: number,
    accountId: string,
    private readonly currency: string,
    rows: readonly (BalanceAffectingRow & { date: Date })[],
  ) {
    this.changes = rows.flatMap((row) =>
      balanceEffects(row)
        .filter((effect) => effect.accountId === accountId && effect.currency === currency)
        .map(({ delta }) => ({ at: row.date, delta })),
    );
  }

  /** Операции с датой ровно `moment` уже учтены. */
  at(moment: Date): number {
    return roundToCurrency(
      this.after(moment).reduce((balance, { delta }) => balance - delta, this.current),
      this.currency,
    );
  }

  /** Движения позже `moment`. */
  after(moment: Date): BalanceChange[] {
    return this.changes.filter(({ at }) => at > moment);
  }
}
