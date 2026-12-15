import { shallowRef, toValue, type MaybeRefOrGetter, type ShallowRef } from 'vue';
import { useEventListener } from '@vueuse/core';

/**
 * Вертикальная прокрутка контейнера только по факту события: `useScroll`
 * читает `getComputedStyle` ради `arrivedState` и форсит раскладку прямо в
 * кадре монтирования страницы.
 */
export function useScrollTop(
  target: MaybeRefOrGetter<HTMLElement | null | undefined>,
): ShallowRef<number> {
  const scrollTop = shallowRef(0);
  useEventListener(
    target,
    'scroll',
    () => {
      const el = toValue(target);
      if (el) scrollTop.value = el.scrollTop;
    },
    { passive: true },
  );
  return scrollTop;
}
