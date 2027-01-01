import { currencyDecimals, roundToCurrency } from '../../../shared/domain/value-objects';
import type { ImportedTransaction } from './models';

/** Столько уведомлений подряд должно не сойтись: одиночные приходят не по порядку. */
export const DIVERGED_IN_A_ROW = 3;

export const RECONCILED_DAYS = 30;

/** Тийины приложение не показывает: расхождение в них выглядело бы как «0 сум». */
const SMALLEST_VISIBLE: Record<string, number> = { UZS: 1 };

function isSame(a: number, b: number, currency: string): boolean {
  const difference = Math.abs(roundToCurrency(a - b, currency));
  return difference < (SMALLEST_VISIBLE[currency] ?? 10 ** -currencyDecimals(currency));
}

export type CardNotification = Pick<
  ImportedTransaction,
  'type' | 'amount' | 'currency' | 'merchant' | 'balanceAfter' | 'status'
> & { cardMask: string; occurredAt: Date };

type BankBalance = CardNotification & { balanceAfter: number };

/** Остаток счёта в приложении на момент и движения после него. */
export interface AppBalance {
  at(moment: Date): number;
  after(moment: Date): { at: Date; delta: number }[];
}

/** Уведомления счёта, которые можно сверить с его остатком. */
export interface CardSeries {
  cardMask: string;
  currency: string;
  /** От новых к старым. */
  balances: BankBalance[];
  /** Ещё не подтверждены: деньги в банке двинулись, в приложении — нет. */
  pending: CardNotification[];
}

/** Расхождение (см. GLOSSARY). */
export interface Divergence {
  cardMask: string;
  currency: string;
  bankBalance: number;
  /** Вместе с неподтверждёнными импортами, на момент последнего уведомления. */
  appBalance: number;
  /** Банк минус приложение. */
  difference: number;
  pendingCount: number;
  /** Последнее уведомление: на него и посчитаны остатки. */
  checkedAt: Date;
  /** `null` — за весь срок сверки остатки ни разу не сошлись. */
  lastMatchedAt: Date | null;
  divergedAt: Date;
  divergedMerchant: string | null;
}

export interface HiddenDivergence {
  difference: number;
  /** Последнее уведомление на тот момент: пересылают их и с опозданием. */
  at: Date;
}

/** `null` — сверять нечего или остатки несравнимы: у счёта две действующие карты или две валюты. */
export function cardSeries(
  notifications: readonly CardNotification[],
  since: Date,
): CardSeries | null {
  const recent = notifications.filter(({ occurredAt }) => occurredAt >= since);
  const pending = notifications.filter(({ status }) => status === 'pending');
  const cards = new Set(recent.map(({ cardMask }) => cardMask));
  const currencies = new Set([...recent, ...pending].map(({ currency }) => currency));
  if (cards.size !== 1 || currencies.size !== 1) return null;

  const balances = recent
    .filter((notification): notification is BankBalance => notification.balanceAfter !== null)
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  if (balances.length < DIVERGED_IN_A_ROW) return null;
  return { cardMask: [...cards][0], currency: [...currencies][0], balances, pending };
}

export function findDivergence(series: CardSeries, app: AppBalance): Divergence | null {
  const { cardMask, currency, balances, pending } = series;
  const round = (amount: number) => roundToCurrency(amount, currency);
  const same = (a: number, b: number) => isSame(a, b, currency);
  const pendingBy = (moment: Date) => pending.filter(({ occurredAt }) => occurredAt <= moment);

  const missed: { at: Date; merchant: string | null; expected: number; differences: number[] }[] =
    [];
  let lastMatchedAt: Date | null = null;
  for (const minute of byMinute(balances)) {
    const [{ occurredAt: at, merchant }] = minute;
    const expected = round(app.at(at) + sumOf(pendingBy(at)));
    const differences = minute.map(({ balanceAfter }) => round(balanceAfter - expected));
    if (differences.some((difference) => same(difference, 0))) {
      lastMatchedAt = at;
      break;
    }
    missed.push({ at, merchant, expected, differences });
  }

  const missedCount = missed.reduce((count, { differences }) => count + differences.length, 0);
  if (missedCount < DIVERGED_IN_A_ROW) return null;

  const latest = missed[0];
  const previous = missed.at(1);
  const difference =
    latest.differences.find((value) => previous?.differences.some((other) => same(value, other))) ??
    latest.differences[0];
  const later = [
    ...app.after(latest.at),
    ...pending
      .filter(({ occurredAt }) => occurredAt > latest.at)
      .map((notification) => ({ at: notification.occurredAt, delta: deltaOf(notification) })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (hasRun(later, (sum) => same(sum, difference))) return null;

  const first = missed[missed.length - 1];
  return {
    cardMask,
    currency,
    bankBalance: round(latest.expected + difference),
    appBalance: latest.expected,
    difference,
    pendingCount: pendingBy(latest.at).length,
    checkedAt: latest.at,
    lastMatchedAt,
    divergedAt: first.at,
    divergedMerchant: first.merchant,
  };
}

/** Скрыто, пока разница та же и остатки с тех пор ни разу не сошлись. */
export function isHidden(
  { difference, currency, lastMatchedAt }: Divergence,
  hidden: HiddenDivergence | null,
): boolean {
  if (!hidden || !isSame(hidden.difference, difference, currency)) return false;
  return lastMatchedAt === null || lastMatchedAt <= hidden.at;
}

function deltaOf({ type, amount }: CardNotification): number {
  return (type === 'income' ? 1 : -1) * (amount ?? 0);
}

function sumOf(pending: readonly CardNotification[]): number {
  return pending.reduce((sum, notification) => sum + deltaOf(notification), 0);
}

/**
 * Недостающее записали позже уведомления, одной операцией или несколькими подряд. С нынешним
 * остатком не сравнить: до и после могли пройти другие.
 */
function hasRun(later: readonly { delta: number }[], isMissing: (sum: number) => boolean): boolean {
  return later.some((_, start) => {
    let sum = 0;
    return later.slice(start).some(({ delta }) => isMissing((sum += delta)));
  });
}

/** Банк ставит время до минуты, и порядок внутри неё неизвестен. */
function byMinute(balances: readonly BankBalance[]): BankBalance[][] {
  const minutes = new Map<number, BankBalance[]>();
  for (const balance of balances) {
    const minute = balance.occurredAt.getTime();
    minutes.set(minute, [...(minutes.get(minute) ?? []), balance]);
  }
  return [...minutes.values()];
}
