/** Меньше половины младшего разряда криптовалюты (1e-8): такой остаток считается нулём. */
export const QUANTITY_EPSILON = 5e-9;

/**
 * Движение одной криптовалюты в операции. `usd` — стоимость операции в USD, `null` — оценить
 * нечем. `lost` — количество ушло без выручки (комиссия сети): уплаченное остаётся на остатке.
 */
export type Movement =
  | { kind: 'in'; quantity: number; usd: number | null }
  | { kind: 'out'; quantity: number; usd: number | null }
  | { kind: 'lost'; quantity: number };

export interface CostBasis {
  /** Количество, которое объясняет история. */
  quantity: number;
  /** Уплачено за это количество; `null` — у какого-то поступления нет стоимости. */
  cost: number | null;
  realized: number | null;
}

/** Скользящее среднее в USD (ADR 0003): выбытие списывает стоимость по средней цене. */
export function foldCostBasis(movements: readonly Movement[]): CostBasis {
  let quantity = 0;
  let cost: number | null = 0;
  let realized: number | null = 0;

  for (const movement of movements) {
    if (movement.kind === 'in') {
      quantity += movement.quantity;
      cost = cost === null || movement.usd === null ? null : cost + movement.usd;
      continue;
    }

    if (movement.kind === 'lost') {
      quantity -= movement.quantity;
      if (quantity <= QUANTITY_EPSILON) {
        // Ушло всё: уплаченное больше не за что держать, это убыток.
        realized = realized === null || cost === null ? null : realized - cost;
        cost = 0;
        quantity = 0;
      }
      continue;
    }

    if (movement.quantity <= 0) continue;
    const covered = Math.min(movement.quantity, Math.max(quantity, 0));
    const removed =
      cost === null ? null : quantity > QUANTITY_EPSILON ? cost * (covered / quantity) : 0;
    // Часть сверх известного остатка истории неоткуда списать: прибыли по ней не выдумываем.
    const proceeds = movement.usd === null ? null : movement.usd * (covered / movement.quantity);
    realized =
      realized === null || removed === null || proceeds === null
        ? null
        : realized + proceeds - removed;
    if (cost !== null && removed !== null) cost -= removed;
    quantity = Math.max(quantity - movement.quantity, 0);
  }

  return { quantity, cost, realized };
}

/** Чистое изменение количества по истории, без отсечения ухода в минус. */
export function netQuantity(movements: readonly Movement[]): number {
  return movements.reduce(
    (total, m) => (m.kind === 'in' ? total + m.quantity : total - m.quantity),
    0,
  );
}
