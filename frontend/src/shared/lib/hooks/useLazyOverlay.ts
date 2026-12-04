import { ref } from 'vue';

/**
 * Шторка, которая монтируется при первом открытии и дальше живёт: чанк не грузится заранее,
 * а закрытие идёт с анимацией. `requested` — для `v-if`, `show` — для `v-model`.
 */
export function useLazyOverlay() {
  const show = ref(false);
  const requested = ref(false);
  function open() {
    requested.value = true;
    show.value = true;
  }
  return { show, requested, open };
}
