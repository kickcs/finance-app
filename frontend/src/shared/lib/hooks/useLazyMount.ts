import { ref, watch, type Ref } from 'vue';

/**
 * Монтирует тяжёлое всплывающее окно только после первого открытия и оставляет
 * его в дереве дальше: до первого открытия vaul вешает слушатель скролла и
 * читает позицию окна на каждой странице, а после закрытия окно нужно ради
 * анимации ухода.
 */
export function useLazyMount(open: () => boolean): Ref<boolean> {
  const mounted = ref(open());
  watch(open, (value) => {
    if (value) mounted.value = true;
  });
  return mounted;
}
