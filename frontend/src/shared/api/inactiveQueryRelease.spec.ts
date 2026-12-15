import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/vue-query';
import { releaseInactiveQueryOptionsOnUnmount } from './inactiveQueryRelease';

function createClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 60_000, retry: false, staleTime: 0 } },
  });
  releaseInactiveQueryOptionsOnUnmount(client);
  return client;
}

async function waitUntil(condition: () => boolean) {
  for (let i = 0; i < 50; i++) {
    if (condition()) return;
    await Promise.resolve();
  }
  throw new Error('condition was not met');
}

describe('releaseInactiveQueryOptionsOnUnmount', () => {
  it('снимает queryFn после отписки последнего наблюдателя и сохраняет данные', async () => {
    const client = createClient();
    const queryKey = ['release-test'];
    const queryFn = vi.fn(async () => 'data');

    const observer = new QueryObserver(client, { queryKey, queryFn });
    const unsubscribe = observer.subscribe(() => {});
    await waitUntil(() => client.getQueryData(queryKey) === 'data');

    unsubscribe();

    const query = client.getQueryCache().find({ queryKey })!;
    expect(query.getObserversCount()).toBe(0);
    expect(query.options.queryFn).toBeUndefined();
    expect(query.state.data).toBe('data');
  });

  it('восстанавливает опции при повторном монтировании и умеет перезапрашивать', async () => {
    const client = createClient();
    const queryKey = ['remount-test'];
    const firstQueryFn = vi.fn(async () => 1);
    const secondQueryFn = vi.fn(async () => 2);

    const first = new QueryObserver(client, { queryKey, queryFn: firstQueryFn });
    const unsubscribeFirst = first.subscribe(() => {});
    await waitUntil(() => client.getQueryData(queryKey) === 1);
    unsubscribeFirst();

    const query = client.getQueryCache().find({ queryKey })!;
    expect(query.options.queryFn).toBeUndefined();

    const second = new QueryObserver(client, { queryKey, queryFn: secondQueryFn });
    const unsubscribeSecond = second.subscribe(() => {});
    await waitUntil(() => client.getQueryData(queryKey) === 2);

    expect(secondQueryFn).toHaveBeenCalledTimes(1);
    unsubscribeSecond();
  });

  it('не трогает опции во время запроса и снимает их после его завершения без наблюдателей', async () => {
    const client = createClient();
    const queryKey = ['inflight-test'];
    let resolveFetch: (value: string) => void = () => {};
    const queryFn = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const observer = new QueryObserver(client, { queryKey, queryFn });
    const unsubscribe = observer.subscribe(() => {});
    await waitUntil(() => queryFn.mock.calls.length === 1);

    const query = client.getQueryCache().find({ queryKey })!;
    unsubscribe();
    expect(query.state.fetchStatus).toBe('fetching');
    expect(query.options.queryFn).toBe(queryFn);

    resolveFetch('done');
    await waitUntil(() => query.state.fetchStatus === 'idle');

    expect(query.options.queryFn).toBeUndefined();
    expect(query.state.data).toBe('done');
  });
});
