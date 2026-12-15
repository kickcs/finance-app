import { isPageTransitioning } from '@/app/router';
import { useDeferredDraggable } from '@/shared/lib/hooks/useDeferredDraggable';

/** Список счетов до готовности vuedraggable рисует обычные строки; модуль грузится после слайда. */
export function useAccountsReorder() {
  const { draggable, ready, preload } = useDeferredDraggable({
    isTransitioning: isPageTransitioning,
  });
  return { draggable, reorderReady: ready, preload };
}
