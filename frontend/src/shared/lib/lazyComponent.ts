import { defineAsyncComponent, type AsyncComponentLoader, type Component } from 'vue';

const ONLINE_RETRIES = 2;
const RETRY_DELAY_MS = 1500;

/**
 * `defineAsyncComponent` для module scope. Vue навсегда кэширует отклонённую загрузку,
 * поэтому провал не отдаём сразу: офлайн ждём сеть, онлайн пробуем ещё пару раз.
 */
export function lazyComponent<T extends Component>(
  loader: AsyncComponentLoader<T>,
  options: { delay?: number } = {},
): T {
  return defineAsyncComponent<T>({
    loader,
    ...options,
    onError(_error, retry, fail, attempts) {
      if (navigator.onLine === false) {
        window.addEventListener('online', () => retry(), { once: true });
      } else if (attempts <= ONLINE_RETRIES) {
        setTimeout(retry, RETRY_DELAY_MS * attempts);
      } else {
        fail();
      }
    },
  });
}
