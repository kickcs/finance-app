import { describe, it, expect, vi, afterEach } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { useDeferredDraggable } from './useDeferredDraggable';

vi.mock('vuedraggable', () => ({ default: {} }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useDeferredDraggable', () => {
  it('начинает загрузку только после конца перехода', async () => {
    let idleCallback: (() => void) | null = null;
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn((callback: () => void) => {
        idleCallback = callback;
        return 1;
      }),
    );
    vi.stubGlobal('cancelIdleCallback', vi.fn());

    const transitioning = ref(true);
    const scope = effectScope();
    const state = scope.run(() =>
      useDeferredDraggable({
        isTransitioning: transitioning,
        enabled: true,
      }),
    )!;
    expect(state.ready.value).toBe(false);
    expect(idleCallback).toBeNull();

    transitioning.value = false;
    await nextTick();
    expect(idleCallback).not.toBeNull();

    idleCallback!();
    await flushPromises();
    expect(state.ready.value).toBe(true);
    scope.stop();
  });

  it('preload стартует загрузку сразу, не дожидаясь перехода', async () => {
    const transitioning = ref(true);
    const scope = effectScope();
    const state = scope.run(() =>
      useDeferredDraggable({
        isTransitioning: transitioning,
        enabled: true,
      }),
    )!;

    state.preload();
    await flushPromises();
    expect(state.ready.value).toBe(true);
    scope.stop();
  });

  it('не подменяет строки посреди нажатия — ждёт click после pointerup', async () => {
    vi.useFakeTimers();
    const scope = effectScope();
    const state = scope.run(() => useDeferredDraggable({ isTransitioning: true }))!;

    window.dispatchEvent(new Event('pointerdown'));
    state.preload();
    await flushPromises();
    expect(state.ready.value).toBe(false);

    window.dispatchEvent(new Event('pointerup'));
    expect(state.ready.value).toBe(false);
    window.dispatchEvent(new Event('click'));
    vi.runAllTimers();
    expect(state.ready.value).toBe(true);

    scope.stop();
    vi.useRealTimers();
  });

  it('не загружает модуль, если сортировка выключена', async () => {
    const idle = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const scope = effectScope();
    const state = scope.run(() =>
      useDeferredDraggable({
        isTransitioning: false,
        enabled: false,
      }),
    )!;
    await nextTick();
    expect(idle).not.toHaveBeenCalled();
    expect(state.ready.value).toBe(false);
    scope.stop();
  });
});
