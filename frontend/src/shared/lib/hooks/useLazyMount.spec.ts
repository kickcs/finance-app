import { describe, it, expect } from 'vitest';
import { nextTick, ref } from 'vue';
import { useLazyMount } from './useLazyMount';

describe('useLazyMount', () => {
  it('не монтирует закрытое окно и оставляет смонтированным после первого открытия', async () => {
    const open = ref(false);
    const mounted = useLazyMount(() => open.value);

    expect(mounted.value).toBe(false);

    open.value = true;
    await nextTick();
    expect(mounted.value).toBe(true);

    open.value = false;
    await nextTick();
    expect(mounted.value).toBe(true);
  });

  it('сразу смонтировано, если открыто с первого рендера', () => {
    const mounted = useLazyMount(() => true);
    expect(mounted.value).toBe(true);
  });
});
