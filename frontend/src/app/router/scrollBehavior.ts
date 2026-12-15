import { useEventListener } from '@vueuse/core';
import type { RouterScrollBehavior } from 'vue-router';

/**
 * Позиция окна для истории навигаций без чтения `window.scrollY` в момент
 * смены страницы: после патча нового DOM это форсит раскладку. Слушатель
 * пассивный, а `false` говорит роутеру не дёргать `window.scrollTo` зря —
 * например, на страницах с собственным скроллером окно и так на нуле.
 */
export function createScrollBehavior(): RouterScrollBehavior {
  const position = { left: 0, top: 0 };

  if (typeof window !== 'undefined') {
    position.left = window.scrollX;
    position.top = window.scrollY;
    useEventListener(
      window,
      'scroll',
      () => {
        position.left = window.scrollX;
        position.top = window.scrollY;
      },
      { passive: true },
    );
  }

  return (_to, _from, savedPosition) => {
    if (savedPosition) {
      const left = savedPosition.left ?? 0;
      const top = savedPosition.top ?? 0;
      // Возврат туда, где окно уже стоит, не нуждается в повторной прокрутке.
      if (left === position.left && top === position.top) return false;
      return savedPosition;
    }
    if (position.left === 0 && position.top === 0) return false;
    return { top: 0 };
  };
}
