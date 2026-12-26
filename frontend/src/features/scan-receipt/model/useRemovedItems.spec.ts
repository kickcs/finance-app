import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import type { ReceiptItem } from './types';
import { useRemovedItems } from './useRemovedItems';

function item(id: string, assigned: string[] = []): ReceiptItem {
  return {
    id,
    name: id,
    qty: 2,
    unitPrice: 100,
    ocrTotalPrice: null,
    assignedParticipantIds: assigned,
  };
}

function setup(ids: string[]) {
  const items = ref(ids.map((id) => item(id)));
  const removed = useRemovedItems({
    items,
    deleteItem: (id) => {
      const index = items.value.findIndex((i) => i.id === id);
      if (index === -1) return null;
      const [deleted] = items.value.splice(index, 1);
      return { item: deleted, index };
    },
    restoreItem: (restored, index) => items.value.splice(index, 0, restored),
  });
  const sheet = () =>
    removed.rows.value.map((row) => (row.kind === 'removed' ? `[${row.id}]` : row.id)).join(' ');
  return { items, removed, sheet };
}

describe('useRemovedItems', () => {
  it('оставляет полосу на месте удалённой строки', () => {
    const { removed, sheet, items } = setup(['a', 'b', 'c']);
    removed.remove('b');
    expect(sheet()).toBe('a [b] c');
    expect(items.value.map((i) => i.id)).toEqual(['a', 'c']);
  });

  it('у каждой удалённой строки своя полоса, порядок не зависит от очерёдности удаления', () => {
    const forward = setup(['a', 'b', 'c', 'd']);
    ['a', 'b', 'c'].forEach(forward.removed.remove);
    expect(forward.sheet()).toBe('[a] [b] [c] d');

    const backward = setup(['a', 'b', 'c', 'd']);
    ['c', 'b', 'a'].forEach(backward.removed.remove);
    expect(backward.sheet()).toBe('[a] [b] [c] d');
  });

  it('возвращает строку на прежнее место вместе с людьми', () => {
    const { removed, sheet, items } = setup(['a', 'b', 'c', 'd']);
    items.value[2].assignedParticipantIds = ['me', 'anna'];
    ['b', 'c', 'd'].forEach(removed.remove);

    removed.restore('c');

    expect(sheet()).toBe('a [b] c [d]');
    expect(items.value[1].assignedParticipantIds).toEqual(['me', 'anna']);
  });

  it('возвращает все строки в исходном порядке, в какой бы очерёдности их ни вернули', () => {
    const { removed, sheet } = setup(['a', 'b', 'c', 'd']);
    ['c', 'a', 'd', 'b'].forEach(removed.remove);
    ['d', 'b', 'a', 'c'].forEach(removed.restore);
    expect(sheet()).toBe('a b c d');
  });

  it('полоса после разделённой строки остаётся после последней из частей', () => {
    const { removed, sheet, items } = setup(['a', 'b', 'c']);
    removed.remove('b');
    removed.replaceRow('a', () => items.value.splice(0, 1, item('a1'), item('a2')));
    expect(sheet()).toBe('a1 a2 [b] c');
  });
});
