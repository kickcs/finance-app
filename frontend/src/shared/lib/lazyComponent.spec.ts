import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, type Component } from 'vue';
import { lazyComponent } from './lazyComponent';

const Target = defineComponent({ name: 'Target', render: () => null });

function load(wrapper: Component): Promise<Component> {
  return (wrapper as unknown as { __asyncLoader: () => Promise<Component> }).__asyncLoader();
}

describe('lazyComponent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('повторяет загрузку после сбоя в сети', async () => {
    const loader = vi.fn().mockRejectedValueOnce(new Error('net')).mockResolvedValue(Target);
    const result = load(lazyComponent(loader));
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe(Target);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('офлайн ждёт возврата сети', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const loader = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Target);
    const result = load(lazyComponent(loader));
    await vi.runAllTimersAsync();
    expect(loader).toHaveBeenCalledTimes(1);

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await expect(result).resolves.toBe(Target);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('сдаётся после нескольких попыток онлайн', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('gone'));
    const result = load(lazyComponent(loader));
    const settled = expect(result).rejects.toThrow('gone');
    await vi.runAllTimersAsync();
    await settled;
    expect(loader).toHaveBeenCalledTimes(3);
  });
});
