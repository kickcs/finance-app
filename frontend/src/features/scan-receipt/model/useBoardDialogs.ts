import { computed, ref, type Ref } from 'vue';
import type { ReceiptItem } from './types';

export type BoardDialog = 'edit' | 'split' | 'charge' | 'people' | 'link';

/** Окна поверх листа: открыто не больше одного. */
export function useBoardDialogs(items: Ref<ReceiptItem[]>) {
  const openDialog = ref<BoardDialog | null>(null);
  const dialogItemId = ref<string | null>(null);
  const dialogItem = computed(() => items.value.find((i) => i.id === dialogItemId.value) ?? null);

  function openForItem(kind: 'edit' | 'split', itemId: string) {
    dialogItemId.value = itemId;
    openDialog.value = kind;
  }

  /** Окно может сообщить о закрытии, когда на его месте уже открыто другое. */
  function syncDialog(kind: BoardDialog, open: boolean) {
    if (!open && openDialog.value === kind) openDialog.value = null;
  }

  /** `false` — закрывать было нечего. */
  function dismissDialog(): boolean {
    if (!openDialog.value) return false;
    openDialog.value = null;
    return true;
  }

  return { openDialog, dialogItemId, dialogItem, openForItem, syncDialog, dismissDialog };
}
