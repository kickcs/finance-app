import { useEventListener } from '@vueuse/core';
import {
  defineAsyncComponent,
  onScopeDispose,
  ref,
  toValue,
  watch,
  type Component,
  type MaybeRefOrGetter,
} from 'vue';

let draggablePromise: Promise<Component> | null = null;

function loadDraggable(): Promise<Component> {
  draggablePromise ??= import('vuedraggable')
    .then((module) => (module as { default?: Component }).default ?? (module as Component))
    .catch((error) => {
      draggablePromise = null;
      throw error;
    });
  return draggablePromise;
}

export interface DeferredDraggableOptions {
  /** Флаг перехода страницы: загрузка стартует только после его окончания. */
  isTransitioning?: MaybeRefOrGetter<boolean | undefined>;
  /** Нужна ли сортировка на этом экране/платформе (например, только десктоп). */
  enabled?: MaybeRefOrGetter<boolean>;
}

/**
 * vuedraggable — UMD с SortableJS, который не нужен в кадре въезда страницы.
 * Пока модуль грузится после перехода, разметка рисуется обычными строками;
 * <draggable> подменяет их, когда чанк готов. Нажатие на ручку до этого лишь
 * запускает загрузку — следующий жест уже перетаскивает.
 * Подмена ждёт конца нажатия: иначе нажатая строка уходит из DOM и click теряется.
 */
export function useDeferredDraggable(options: DeferredDraggableOptions = {}) {
  const ready = ref(false);
  const draggable = defineAsyncComponent(loadDraggable);
  let idleHandle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let pressed = false;
  let swapPending = false;
  let stopClickWait: (() => void) | null = null;

  const swap = () => {
    if (!disposed) ready.value = true;
  };

  // click приходит после pointerup, на iOS — отдельной задачей; подменяем строки после него.
  function swapAfterClick() {
    const done = () => {
      stopClickWait?.();
      setTimeout(swap, 0);
    };
    const fallback = setTimeout(done, 500);
    window.addEventListener('click', done, { capture: true, once: true });
    stopClickWait = () => {
      clearTimeout(fallback);
      window.removeEventListener('click', done, { capture: true });
      stopClickWait = null;
    };
  }

  useEventListener(window, 'pointerdown', () => (pressed = true), { capture: true, passive: true });
  useEventListener(
    window,
    ['pointerup', 'pointercancel'],
    () => {
      pressed = false;
      if (!swapPending) return;
      swapPending = false;
      swapAfterClick();
    },
    { capture: true, passive: true },
  );

  function clearScheduled() {
    if (idleHandle !== null) {
      if (typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(idleHandle);
      idleHandle = null;
    }
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function startLoad() {
    if (ready.value || disposed) return;
    loadDraggable()
      .then(() => {
        if (pressed) swapPending = true;
        else swap();
      })
      .catch(() => {});
  }

  function scheduleLoad() {
    if (ready.value || disposed || idleHandle !== null || timer !== null) return;
    if (typeof requestIdleCallback !== 'undefined') {
      idleHandle = requestIdleCallback(
        () => {
          idleHandle = null;
          startLoad();
        },
        { timeout: 2000 },
      );
    } else {
      timer = setTimeout(() => {
        timer = null;
        startLoad();
      }, 0);
    }
  }

  watch(
    () => {
      const enabled = options.enabled === undefined ? true : toValue(options.enabled);
      return enabled && !toValue(options.isTransitioning);
    },
    (canLoad) => {
      if (canLoad) scheduleLoad();
    },
    { immediate: true },
  );

  onScopeDispose(() => {
    disposed = true;
    clearScheduled();
    stopClickWait?.();
  });

  return { draggable, ready, preload: startLoad };
}
