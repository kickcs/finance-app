import { Inject, Injectable } from '@nestjs/common';
import { isFiatCurrencyCode } from '../../../../shared/domain/value-objects';
import {
  EXCHANGE_RATE_CACHE,
  type IExchangeRateCache,
} from '../../../exchange/application/services/exchange-rate-cache.service';
import { isUsdStablecoinCode } from '../../domain/stablecoins';
import { USD } from './crypto-currency.response';

export interface MoneySide {
  amount: number;
  currency: string;
}

/** Операция, которой нужен снимок: структурно совпадает с агрегатом транзакции. */
export interface Revaluable {
  readonly needsRevaluation: boolean;
  readonly moneySides: MoneySide[];
  revalue(usdValue: number | null): void;
}

export interface UsdFold {
  byCurrency: Record<string, number>;
  /** Часть криптовалюты не оценить: в итог она не вошла. */
  isIncomplete: boolean;
}

/** Снимок хранится с той же точностью, что и суммы (ADR 0002). */
const SNAPSHOT_FACTOR = 1e8;

export function roundSnapshot(value: number): number {
  return Math.round(value * SNAPSHOT_FACTOR) / SNAPSHOT_FACTOR;
}

/** Сторона, сумма которой и есть доллары: стейблкоин приравнен к USD (ADR 0003). */
function isDollarSide(side: MoneySide): boolean {
  return side.currency === USD || isUsdStablecoinCode(side.currency);
}

/** Стоимость операций в криптовалюте в USD (ADR 0003). */
@Injectable()
export class UsdValuationService {
  constructor(@Inject(EXCHANGE_RATE_CACHE) private readonly rates: IExchangeRateCache) {}

  /**
   * Снимок операции со стороной в криптовалюте: сумма долларовой стороны, иначе курс первой
   * оцениваемой стороны — сначала криптовалюта, её курс свежее фиатного. `null` — у операции нет
   * криптовалюты или ни одну сторону не оценить.
   */
  snapshot(sides: MoneySide[]): number | null {
    const crypto = sides.filter((side) => !isFiatCurrencyCode(side.currency));
    if (crypto.length === 0) return null;

    const dollars = sides.find(isDollarSide);
    if (dollars) return roundSnapshot(dollars.amount);

    const fiat = sides.filter((side) => isFiatCurrencyCode(side.currency));
    for (const side of [...crypto, ...fiat]) {
      const value = this.atCurrentRate(side);
      if (value !== null) return roundSnapshot(value);
    }
    return null;
  }

  /** Пишет снимок новой операции и операции, у которой поменялись суммы или валюты. */
  stamp(operation: Revaluable | null): void {
    if (operation?.needsRevaluation) operation.revalue(this.snapshot(operation.moneySides));
  }

  /**
   * Суммы в криптовалюте без снимка переводятся в USD по текущему курсу. Без курса они выпадают,
   * а не считаются по курсу 1. Фиат не трогается.
   */
  foldIntoUsd(byCurrency: Record<string, number>): UsdFold {
    const result: Record<string, number> = {};
    let isIncomplete = false;
    for (const [currency, amount] of Object.entries(byCurrency)) {
      if (isFiatCurrencyCode(currency)) {
        result[currency] = (result[currency] ?? 0) + amount;
        continue;
      }
      const usd = this.atCurrentRate({ amount, currency });
      if (usd === null) {
        if (amount !== 0) isIncomplete = true;
        continue;
      }
      result[USD] = (result[USD] ?? 0) + usd;
    }
    return { byCurrency: result, isIncomplete };
  }

  private atCurrentRate(side: MoneySide): number | null {
    if (isDollarSide(side)) return side.amount;
    const rate = this.rates.resolve(side.currency, USD);
    return rate ? side.amount * rate.rate : null;
  }
}
