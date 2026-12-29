import { describe, expect, it } from 'vitest';
import { findCommonItemIds, orderByPayer } from './splitView';
import type { ParticipantSummary, ReceiptItem } from './types';

function item(id: string, assignedParticipantIds: string[]): ReceiptItem {
  return { id, name: id, qty: 1, unitPrice: 100, ocrTotalPrice: null, assignedParticipantIds };
}

function person(id: string, paidById?: string): ParticipantSummary {
  return { id, name: id, isMe: false, color: '', itemCount: 0, total: 0, items: [], paidById };
}

describe('findCommonItemIds', () => {
  it('сворачивает позиции одной компании, порядок отметок не важен', () => {
    const items = [
      item('Лепёшка', ['a', 'b', 'c']),
      item('Салат', ['c', 'a', 'b']),
      item('Плов', ['a']),
    ];
    expect([...findCommonItemIds(items)]).toEqual(['Лепёшка', 'Салат']);
  });

  it('одну позицию и стол на двоих оставляет строками', () => {
    const items = [
      item('Лепёшка', ['a', 'b', 'c']),
      item('Чай', ['a', 'b']),
      item('Сок', ['a', 'b']),
    ];
    expect(findCommonItemIds(items).size).toBe(0);
  });

  it('из двух компаний берёт ту, что убирает больше строк', () => {
    const items = [
      item('Чай', ['a', 'b', 'c']),
      item('Сок', ['a', 'b', 'c']),
      item('Плов', ['a', 'b', 'c', 'd']),
      item('Салат', ['a', 'b', 'c', 'd']),
    ];
    expect([...findCommonItemIds(items)]).toEqual(['Плов', 'Салат']);
  });
});

describe('orderByPayer', () => {
  it('ставит тех, за кого платят, сразу за плательщиком', () => {
    const people = [person('Дима', 'Анна'), person('Вы'), person('Анна'), person('Олег', 'Вы')];
    expect(orderByPayer(people).map((p) => p.id)).toEqual(['Вы', 'Олег', 'Анна', 'Дима']);
  });
});
