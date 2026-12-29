import { computed } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function useMotion() {
  const preference = usePreferredReducedMotion();
  /** Человек просил меньше движения. */
  const isCalm = computed(() => preference.value === 'reduce');

  /** Высота едет от прежней к новой: то, что стоит под блоком, не прыгает. */
  function animateHeight(el: HTMLElement, from: number, to: number): Animation | undefined {
    if (from === to || isCalm.value) return undefined;
    return el.animate?.(
      [
        { height: `${from}px`, overflow: 'hidden' },
        { height: `${to}px`, overflow: 'hidden' },
      ],
      { duration: 280, easing: EASE_OUT },
    );
  }

  return { isCalm, animateHeight };
}
