import { computed, ref, type Ref } from 'vue';
import type { ReceiptItem } from './types';

interface RemovedItem {
  item: ReceiptItem;
  /** Строка листа, стоявшая прямо перед удалённой; `null` — удалена первая. */
  afterId: string | null;
}

export type SheetRowEntry =
  | { kind: 'item'; id: string; item: ReceiptItem }
  | { kind: 'removed'; id: string; item: ReceiptItem };

interface ItemsApi {
  items: Ref<ReceiptItem[]>;
  deleteItem: (id: string) => { item: ReceiptItem; index: number } | null;
  restoreItem: (item: ReceiptItem, index: number) => void;
}

/**
 * Полосы «удалено — Вернуть» на месте удалённых строк. Живут отдельно от `items`,
 * поэтому не видны ни суммам, ни проверкам, ни черновику.
 */
export function useRemovedItems({ items, deleteItem, restoreItem }: ItemsApi) {
  const removed = ref<RemovedItem[]>([]);

  const rows = computed<SheetRowEntry[]>(() => {
    const byAnchor = new Map(removed.value.map((r) => [r.afterId, r.item]));
    const list: SheetRowEntry[] = [];

    function pushRemovedAfter(anchorId: string | null) {
      let item = byAnchor.get(anchorId);
      while (item) {
        list.push({ kind: 'removed', id: item.id, item });
        item = byAnchor.get(item.id);
      }
    }

    pushRemovedAfter(null);
    for (const item of items.value) {
      list.push({ kind: 'item', id: item.id, item });
      pushRemovedAfter(item.id);
    }
    return list;
  });

  function remove(id: string) {
    const at = rows.value.findIndex((row) => row.id === id);
    const afterId = rows.value[at - 1]?.id ?? null;
    const snapshot = deleteItem(id);
    if (snapshot) removed.value.push({ item: snapshot.item, afterId });
  }

  function restore(id: string) {
    const at = rows.value.findIndex((row) => row.kind === 'removed' && row.id === id);
    if (at === -1) return;
    const { item } = rows.value[at];
    const index = rows.value.slice(0, at).filter((row) => row.kind === 'item').length;
    removed.value = removed.value.filter((r) => r.item.id !== id);
    restoreItem(item, index);
  }

  /** Деление заменяет строку новыми: полоса после неё должна остаться после последней из них. */
  function replaceRow(id: string, change: () => void) {
    const index = items.value.findIndex((item) => item.id === id);
    const lengthBefore = items.value.length;
    change();
    const added = items.value.length - lengthBefore;
    if (index === -1 || added <= 0) return;
    const lastId = items.value[index + added].id;
    removed.value.forEach((r) => {
      if (r.afterId === id) r.afterId = lastId;
    });
  }

  function clear() {
    removed.value = [];
  }

  return { rows, remove, restore, replaceRow, clear };
}
