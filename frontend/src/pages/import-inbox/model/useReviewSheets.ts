import { ref, shallowRef } from 'vue';
import type { ImportDraft } from './importDraft';

export type SheetKind =
  | 'account'
  | 'category'
  | 'comment'
  | 'split'
  | 'debt'
  | 'dismiss'
  | 'threshold';

/** Какая шторка открыта и для какой операции. */
export function useReviewSheets() {
  const openKind = ref<SheetKind | null>(null);
  // Остаётся и после закрытия: шторка ещё уезжает и показывает свои данные.
  const target = shallowRef<ImportDraft | null>(null);
  return {
    openKind,
    target,
    open(kind: SheetKind, draft: ImportDraft | null = null) {
      target.value = draft ?? target.value;
      openKind.value = kind;
    },
    close() {
      openKind.value = null;
    },
  };
}
