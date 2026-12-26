import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { useRecordSequence } from './useRecordSequence';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function record(reduced: boolean) {
  const isSuccess = ref(false);
  const phase = effectScope().run(() => useRecordSequence(isSuccess, () => reduced))!;
  expect(phase.value).toBe('idle');
  isSuccess.value = true;
  await nextTick();
  return phase;
}

describe('useRecordSequence', () => {
  it('печать, уход листа, затем экран успеха', async () => {
    const phase = await record(false);
    expect(phase.value).toBe('stamped');
    vi.advanceTimersByTime(900);
    expect(phase.value).toBe('leaving');
    vi.advanceTimersByTime(620);
    expect(phase.value).toBe('done');
  });

  it('без движения печать всё равно видна, но лист не уезжает', async () => {
    const phase = await record(true);
    expect(phase.value).toBe('stamped');
    vi.advanceTimersByTime(900);
    expect(phase.value).toBe('done');
  });
});
