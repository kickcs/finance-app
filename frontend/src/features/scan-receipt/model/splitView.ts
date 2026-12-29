import type { ParticipantSummary, ParticipantSummaryItem, ReceiptItem } from './types';

/** Те, за кого платят, стоят сразу за своим плательщиком. */
export function orderByPayer(summaries: ParticipantSummary[]): ParticipantSummary[] {
  return summaries
    .filter((person) => !person.paidById)
    .flatMap((payer) => [payer, ...dependentsOf(payer.id, summaries)]);
}

export function dependentsOf(
  payerId: string,
  summaries: ParticipantSummary[],
): ParticipantSummary[] {
  return summaries.filter((person) => person.paidById === payerId);
}

export function sumShares(items: ParticipantSummaryItem[]): number {
  return items.reduce((sum, item) => sum + item.share, 0);
}

/** Меньше людей — это ещё не общий стол, такие позиции понятнее строками. */
const MIN_COMMON_PEOPLE = 3;

/**
 * Позиции, которые ела одна и та же компания: в «Итоге» они свёрнуты в строку «Общее».
 * Групп может быть несколько, сворачивается та, что убирает больше всего строк.
 */
export function findCommonItemIds(items: ReceiptItem[]): Set<string> {
  const groups = new Map<string, ReceiptItem[]>();
  for (const item of items) {
    if (item.assignedParticipantIds.length < MIN_COMMON_PEOPLE) continue;
    const key = [...item.assignedParticipantIds].sort().join();
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const hiddenLines = (group: ReceiptItem[]) =>
    group.length * group[0].assignedParticipantIds.length;
  const [largest] = [...groups.values()]
    .filter((group) => group.length > 1)
    .sort((a, b) => hiddenLines(b) - hiddenLines(a));
  return new Set(largest?.map((item) => item.id));
}
