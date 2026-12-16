import { watch, type Ref } from 'vue';
import { useEventListener, useTimeoutFn } from '@vueuse/core';

/** Сдвиг пальца по горизонтали, после которого нажатие становится протяжкой. */
const SCRUB_THRESHOLD = 6;
/** Насколько выше или ниже панели можно отпустить палец, чтобы нажатие ещё сработало. */
const RELEASE_SLACK = 24;
/** Сколько отпущенное касание ждёт click своей кнопки, прежде чем вернуть линзу. */
const TAP_CLICK_WAIT = 400;

/**
 * Позиция линзы в слотах для пальца на `raw`. Слот `addSlot` («+», он в середине панели) линза
 * не занимает: пока палец между его соседями, она стоит на ближайшем из них.
 */
export function lensPosition(raw: number, count: number, addSlot: number): number {
  const pos = Math.min(Math.max(raw, 0), count - 1);
  if (addSlot < 0 || Math.abs(pos - addSlot) >= 1) return pos;
  return pos < addSlot ? addSlot - 1 : addSlot + 1;
}

interface Gesture {
  pointerId: number;
  startX: number;
  anchor: number;
  pos: number;
  moved: boolean;
  /** Нажата сама кнопка вкладки: тогда касание переходит её click, иначе — на отпускании. */
  onButton: boolean;
  rect: DOMRect;
}

interface LensScrubOptions {
  nav: Readonly<Ref<HTMLElement | null>>;
  /** Элемент линзы: на нём живут `--lens-pos` и `--lens-finger`. */
  lens: Readonly<Ref<HTMLElement | null>>;
  count: number;
  addSlot: number;
  activeIndex: Readonly<Ref<number>>;
  select: (index: number) => unknown;
}

/**
 * Протяжка пальцем по стеклянной панели, как в таб-баре iOS 26. JS только пишет цель линзы в
 * CSS-переменную, а едет она CSS-переходом: занятый новой страницей главный поток её не держит.
 */
export function useLensScrub({ nav, lens, count, addSlot, activeIndex, select }: LensScrubOptions) {
  let gesture: Gesture | null = null;
  let placed: number | null = null;
  let navigationSeq = 0;
  let swallowClick = false;

  /** `null` возвращает линзу на активную вкладку, которую ведёт `--lens-i` в шаблоне. */
  function place(pos: number | null) {
    placed = pos;
    if (pos === null) lens.value?.style.removeProperty('--lens-pos');
    else lens.value?.style.setProperty('--lens-pos', String(pos));
    nav.value?.toggleAttribute(
      'data-lens-away',
      pos !== null && Math.abs(pos - activeIndex.value) > 0.01,
    );
  }

  function hold(held: boolean) {
    nav.value?.toggleAttribute('data-lens-held', held);
  }

  function follow(clientX: number, rect: DOMRect) {
    lens.value?.style.setProperty('--lens-finger', `${clientX - rect.left}px`);
  }

  /** Линза ждёт на выбранной вкладке, пока роутер не ответит: потом её снова ведёт маршрут. */
  function go(index: number) {
    const mine = ++navigationSeq;
    place(index);
    void Promise.resolve(select(index)).finally(() => {
      if (mine === navigationSeq && !gesture) place(null);
    });
  }

  const tapUnanswered = useTimeoutFn(() => place(null), TAP_CLICK_WAIT, { immediate: false });

  function cancel() {
    if (!gesture) return;
    gesture = null;
    hold(false);
    place(null);
  }

  useEventListener(nav, 'pointerdown', (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || gesture || !nav.value) return;
    // Жест начинается из любой точки слота, как в iOS, а не только с кнопки 48×48.
    const rect = nav.value.getBoundingClientRect();
    const slot = Math.floor(((event.clientX - rect.left) / rect.width) * count);
    const anchor = Math.min(Math.max(slot, 0), count - 1);
    if (anchor === addSlot) return;
    gesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      anchor,
      pos: anchor,
      moved: false,
      onButton: (event.target as Element).closest('[data-lens-slot]') !== null,
      rect,
    };
    swallowClick = false;
    tapUnanswered.stop();
    navigationSeq++;
    hold(true);
    place(anchor);
    follow(event.clientX, rect);
  });

  useEventListener(
    window,
    'pointermove',
    (event: PointerEvent) => {
      if (event.pointerId !== gesture?.pointerId) return;
      const dx = event.clientX - gesture.startX;
      if (!gesture.moved && Math.abs(dx) > SCRUB_THRESHOLD) {
        gesture.moved = true;
        try {
          nav.value?.setPointerCapture(event.pointerId);
        } catch {
          // Указатель уже отпущен: протяжку закончит pointerup.
        }
      }
      if (gesture.moved) {
        gesture.pos = lensPosition(
          gesture.anchor + dx / (gesture.rect.width / count),
          count,
          addSlot,
        );
        place(gesture.pos);
      }
      follow(event.clientX, gesture.rect);
    },
    { passive: true },
  );

  useEventListener(window, 'pointerup', (event: PointerEvent) => {
    if (event.pointerId !== gesture?.pointerId) return;
    const { moved, pos, anchor, onButton, rect } = gesture;
    gesture = null;
    hold(false);
    const near =
      event.clientY >= rect.top - RELEASE_SLACK && event.clientY <= rect.bottom + RELEASE_SLACK;
    if (moved) {
      // Протяжка переходит сама, и click после неё, если браузер его пришлёт, уже лишний.
      swallowClick = true;
      go(Math.round(pos));
    } else if (near && onButton) {
      // Касание кнопки переходит её click: так хаптика остаётся в жесте пользователя.
      tapUnanswered.start();
    } else if (near) {
      go(anchor);
    } else {
      place(null);
    }
  });

  useEventListener(window, 'pointercancel', (event: PointerEvent) => {
    if (event.pointerId === gesture?.pointerId) cancel();
  });
  // Неявный захват касания у кнопки тоже теряется и всплывает сюда: обрывает только свой.
  useEventListener(nav, 'lostpointercapture', (event: PointerEvent) => {
    if (event.pointerId === gesture?.pointerId && event.target === nav.value) cancel();
  });
  useEventListener(window, 'blur', cancel);
  useEventListener(document, 'visibilitychange', () => {
    if (document.hidden) cancel();
  });

  watch(activeIndex, () => {
    if (placed !== null) place(placed);
  });

  /** Клик кнопки — переход; дубль только click после протяжки (с клавиатуры `detail === 0`). */
  function onTabClick(index: number, event: MouseEvent) {
    tapUnanswered.stop();
    if (swallowClick && event.detail !== 0) {
      swallowClick = false;
      return;
    }
    go(index);
  }

  return { onTabClick };
}
