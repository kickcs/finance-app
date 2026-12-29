import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { useRecordSequence } from './useRecordSequence';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useRecordSequence', () => {
  it('печать держится поверх чека, затем открывается экран успеха', async () => {
    const isSuccess = ref(false);
    const phase = effectScope().run(() => useRecordSequence(isSuccess))!;
    expect(phase.value).toBe('idle');

    isSuccess.value = true;
    await nextTick();
    expect(phase.value).toBe('stamped');

    vi.advanceTimersByTime(800);
    expect(phase.value).toBe('done');
  });
});
