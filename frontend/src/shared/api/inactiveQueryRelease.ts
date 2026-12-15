import type { Query, QueryClient } from '@tanstack/vue-query';

// Эти поля — чистые функции модульного уровня или объекты-конфиги: компонентных замыканий не держат.
const SAFE_FUNCTIONS = new Set(['queryKeyHashFn', 'structuralSharing']);
const SAFE_OBJECTS = new Set(['behavior', 'persister', 'meta']);

/**
 * Снимает функциональные опции с запроса без наблюдателей: именно через
 * `queryFn` и `getNextPageParam` `query.options` удерживает setup-скоуп компонента.
 * Мутация на месте обязательна: retryer бесконечного запроса держит тот же объект.
 */
export function releaseInactiveQueryOptions(query: Query): void {
  const options = query.options as unknown as Record<string, unknown>;
  for (const key of Object.keys(options)) {
    if (SAFE_OBJECTS.has(key) || SAFE_FUNCTIONS.has(key)) continue;
    if (typeof options[key] === 'function') {
      options[key] = undefined;
    }
  }
}

/**
 * Освобождает опции запросов, оставшихся без наблюдателей. Новый наблюдатель
 * вернёт их через `query.setOptions`, кэш данных при этом не трогается.
 * Неактивный запрос после этого сам не перезапросится: `refetchQueries()` и
 * `invalidateQueries` с `type`/`refetchType` `'all' | 'inactive'` упадут с «Missing queryFn».
 */
export function releaseInactiveQueryOptionsOnUnmount(client: QueryClient): void {
  const cache = client.getQueryCache();
  cache.subscribe((event) => {
    const { query } = event;
    if (query.getObserversCount() > 0 || query.state.fetchStatus !== 'idle') return;
    if (event.type !== 'observerRemoved' && event.type !== 'updated') return;
    releaseInactiveQueryOptions(query);
  });
}
