import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { until } from '@vueuse/core';
import { navigateBackTo } from '@/app/router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import type { ImportDraft } from '../model/importDraft';
import type { ImportReview } from '../model/useImportReview';

/** Очередь полного экрана: позиция и переход к следующей операции в выбранном порядке. */
export function useImportQueue(
  review: ImportReview,
  current: MaybeRefOrGetter<ImportDraft | null>,
) {
  const router = useRouter();
  const route = useRoute();

  /** «2 из 5» — позиция текущего импорта в очереди на подтверждение. */
  const positionLabel = computed(() => {
    const draft = toValue(current);
    if (!draft) return '';
    // Записанная ещё мгновение складывается в инбоксе, но в очереди её уже нет.
    const queue = review.ordered.value.filter((d) => d === draft || d.status !== 'done');
    const index = queue.indexOf(draft);
    return index === -1 ? '' : `${index + 1} из ${queue.length}`;
  });

  /** Операции после текущей, затем с начала списка. */
  function upcoming(draft: ImportDraft): ImportDraft[] {
    const list = review.ordered.value;
    const index = list.indexOf(draft);
    return [...list.slice(index + 1), ...list.slice(0, Math.max(index, 0))];
  }

  /** Выполняет действие и, если операция закрыта, открывает следующую. */
  async function advanceAfter(draft: ImportDraft, action: () => Promise<boolean>) {
    // Порядок запоминаем до запроса: закрытая операция уйдёт из списка, и место потеряется.
    const queue = upcoming(draft);
    const closed = await action();
    // Пока шла запись, человек мог уйти с этого экрана — уводить его с нового нельзя.
    const isStillHere =
      route.name === ROUTE_NAMES.IMPORT_CONFIRM && route.params.id === draft.item.id;
    if (!closed || !isStillHere) return;
    const next = queue.find((other) => other.status === 'idle' && review.isPending(other));
    router.replace(
      next
        ? { name: ROUTE_NAMES.IMPORT_CONFIRM, params: { id: next.item.id } }
        : { name: ROUTE_NAMES.IMPORT_INBOX },
    );
  }

  // Операцию мог уже писать инбокс: дождёмся итога и пойдём дальше, как после своей записи.
  watch(
    () => toValue(current),
    (draft) => {
      if (!draft || draft.status === 'idle') return;
      advanceAfter(draft, async () => {
        await until(() => draft.status).not.toBe('saving');
        return draft.status === 'done';
      });
    },
    { immediate: true },
  );

  function goToInbox() {
    navigateBackTo({ name: ROUTE_NAMES.IMPORT_INBOX });
  }

  return { positionLabel, advanceAfter, goToInbox };
}
