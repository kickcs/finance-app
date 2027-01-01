import type { BalanceEffect } from '../../domain/services/balance-calculation.service';
import { currencyDecimals } from '../../../../shared/domain/value-objects';

export type BalanceDelta = BalanceEffect;

/**
 * Копилка изменений остатков; деньги копятся целыми младшими единицами валюты (копейки, сатоши),
 * чтобы 0.1 + 0.2 не давало 0.30000000000000004.
 */
export class BalanceLedger {
  private readonly units = new Map<
    string,
    { accountId: string; currency: string; units: number; scale: number }
  >();

  add(accountId: string, currency: string, amount: number): void {
    const key = `${accountId}|${currency}`;
    const entry = this.units.get(key) ?? {
      accountId,
      currency,
      units: 0,
      scale: 10 ** currencyDecimals(currency),
    };
    entry.units += Math.round(amount * entry.scale);
    this.units.set(key, entry);
  }

  /** Провести (`sign` 1) или развернуть (−1) влияние строки на остатки. */
  addEffects(effects: BalanceEffect[], sign: 1 | -1): void {
    for (const effect of effects) this.add(effect.accountId, effect.currency, sign * effect.delta);
  }

  /** Ненулевые изменения в одном порядке для предпросмотра, применения и отмены. */
  deltas(): BalanceDelta[] {
    return [...this.units.values()]
      .filter((entry) => entry.units !== 0)
      .map((entry) => ({
        accountId: entry.accountId,
        currency: entry.currency,
        delta: entry.units / entry.scale,
      }))
      .sort((a, b) => compareText(a.accountId, b.accountId) || compareText(a.currency, b.currency));
  }
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
