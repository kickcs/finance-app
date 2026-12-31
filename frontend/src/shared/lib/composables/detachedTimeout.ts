import { effectScope } from 'vue';
import { useTimeoutFn } from '@vueuse/core';

/** Таймер, который переживает компонент, где его завели. Возвращает остановку. */
export function detachedTimeout(callback: () => void, ms: number): () => void {
  const scope = effectScope(true);
  scope.run(() => useTimeoutFn(callback, ms));
  return () => scope.stop();
}
