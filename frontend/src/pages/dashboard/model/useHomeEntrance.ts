import { computed } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';

let played = false;

/**
 * Вход главной — один раз за сессию. При возврате на неё движение уже дал переход
 * страницы, и повторное проявление секций показывало бы пустой экран поверх слайда.
 */
export function useHomeEntrance() {
  const isFirst = !played;
  played = true;
  const reducedMotion = usePreferredReducedMotion();
  return computed(() => isFirst && reducedMotion.value !== 'reduce');
}
