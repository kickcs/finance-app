import { currencyDecimals, roundAmount } from '@/shared/lib/format/currency';
import type { ReceiptItem, ReceiptCharge } from './types';

type PricedItem = Pick<ReceiptItem, 'qty' | 'unitPrice' | 'ocrTotalPrice'>;

/** Base line total: use OCR totalPrice when available, otherwise qty × unitPrice */
export function calcLineTotal(item: PricedItem): number {
  if (item.ocrTotalPrice !== null && item.ocrTotalPrice > 0) {
    return item.ocrTotalPrice;
  }
  return item.qty * item.unitPrice;
}

/** До знаков, с которыми сумму показывают: сумы целые, у доллара центы. */
function roundShown(value: number, currency: string): number {
  const factor = 10 ** currencyDecimals(currency);
  return Math.round(value * factor) / factor;
}

/** Поровну на `count` частей; остаток от деления достаётся последней. */
export function splitEvenly(total: number, count: number, currency: string): number[] {
  if (count <= 0) return [];
  const factor = 10 ** currencyDecimals(currency);
  const share = Math.floor(Math.round(total * factor) / count) / factor;
  const last = roundAmount(total - share * (count - 1), currency);
  return [...Array<number>(count - 1).fill(share), last];
}

/** Preview amounts for splitting an item by quantity. Returns [firstAmount, secondAmount]. */
export function calcSplitAmounts(
  item: PricedItem,
  firstQty: number,
  currency: string,
): [number, number] {
  const secondQty = item.qty - firstQty;
  if (firstQty <= 0 || secondQty <= 0) return [0, 0];
  if (item.ocrTotalPrice) {
    const first = roundShown((item.ocrTotalPrice * firstQty) / item.qty, currency);
    return [first, roundAmount(item.ocrTotalPrice - first, currency)];
  }
  return [
    roundShown(item.unitPrice * firstQty, currency),
    roundShown(item.unitPrice * secondQty, currency),
  ];
}

/** Concrete amount of a single charge applied to a given subtotal */
export function calcChargeAmount(
  subtotal: number,
  charge: ReceiptCharge,
  currency: string,
): number {
  if (!charge.enabled) return 0;
  if (charge.type === 'amount') return charge.amount;
  return roundShown((subtotal * charge.percent) / 100, currency);
}

/** Sum of all enabled charges (percent and amount), in receipt currency */
export function getTotalChargesAmount(
  subtotal: number,
  charges: ReceiptCharge[],
  currency: string,
): number {
  const total = charges.reduce((sum, c) => sum + calcChargeAmount(subtotal, c, currency), 0);
  return roundAmount(total, currency);
}

/**
 * Суммы строк вместе с их долей сборов — по ним делят чек на людей. Округляется накопленная
 * доля, а не каждая отдельно, поэтому строки всегда сходятся с итогом чека.
 */
export function calcTotalsWithCharges(
  items: (PricedItem & Pick<ReceiptItem, 'id'>)[],
  chargesAmount: number,
  currency: string,
): Map<string, number> {
  const subtotal = items.reduce((sum, item) => sum + calcLineTotal(item), 0);
  let passed = 0;
  let charged = 0;
  return new Map(
    items.map((item) => {
      const base = calcLineTotal(item);
      if (subtotal <= 0) return [item.id, base];
      passed += base;
      const chargedNow =
        passed === subtotal
          ? chargesAmount
          : roundShown((chargesAmount * passed) / subtotal, currency);
      const total = roundAmount(base + chargedNow - charged, currency);
      charged = chargedNow;
      return [item.id, total];
    }),
  );
}
