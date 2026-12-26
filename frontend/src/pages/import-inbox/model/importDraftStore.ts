import { effectScope, ref, shallowReactive, type EffectScope, type Ref } from 'vue';
import type { QueryClient } from '@tanstack/vue-query';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { createImportDraft, type DraftReferences, type ImportDraft } from './importDraft';

/** Сколько строка с галочкой стоит на месте, прежде чем сложиться. */
const DONE_HOLD_MS = 450;

export interface BatchProgress {
  current: number;
  total: number;
}

export interface ImportDraftStore {
  drafts: ReadonlyMap<string, ImportDraft>;
  /** Ход «Записать все»; `null` — запись не идёт. */
  batch: Ref<BatchProgress | null>;
  sync: (items: readonly ImportedTransaction[], references: DraftReferences) => void;
  /** Показать галочку и убрать черновик. */
  finish: (draft: ImportDraft) => void;
  remove: (id: string) => void;
}

function createStore(): ImportDraftStore {
  const drafts = shallowReactive(new Map<string, ImportDraft>());
  const scopes = new Map<string, EffectScope>();
  const batch = ref<BatchProgress | null>(null);

  function ensure(item: ImportedTransaction): ImportDraft {
    const existing = drafts.get(item.id);
    if (existing) return existing;
    const scope = effectScope(true);
    const draft = scope.run(() => createImportDraft(item))!;
    scopes.set(item.id, scope);
    drafts.set(item.id, draft);
    return draft;
  }

  function remove(id: string) {
    drafts.delete(id);
    scopes.get(id)?.stop();
    scopes.delete(id);
  }

  return {
    drafts,
    batch,
    sync(items, references) {
      const present = new Set(items.map((item) => item.id));
      for (const [id, draft] of drafts) {
        if (!present.has(id) && draft.status === 'idle') remove(id);
      }
      for (const item of items) ensure(item).sync(item, references);
    },
    finish(draft) {
      draft.status = 'done';
      setTimeout(() => remove(draft.item.id), DONE_HOLD_MS);
    },
    remove,
  };
}

// Черновики живут дольше экрана: запись продолжается после ухода с него, и журнал теряться не должен.
const stores = new WeakMap<QueryClient, ImportDraftStore>();

export function importDraftStore(queryClient: QueryClient): ImportDraftStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = createStore();
    stores.set(queryClient, store);
  }
  return store;
}
