import { computed } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';
import { transitionName } from '@/app/router';

let claimed = false;

/**
 * Вход главной — при первом её показе за сессию и только без слайда или морфа страницы: поверх них
 * проявление секций выглядит пустым экраном. Вызов расходует право на вход — звать из корня главной.
 */
export function useFirstHomeEntrance() {
  const isFirst = !claimed;
  claimed = true;
  const arrivedBySlide =
    transitionName.value.startsWith('slide') || transitionName.value === 'shared';
  const reducedMotion = usePreferredReducedMotion();
  return computed(() => isFirst && !arrivedBySlide && reducedMotion.value !== 'reduce');
}
