import { describe, it, expect, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useScrollTop } from './useScrollTop';

describe('useScrollTop', () => {
  it('начинает с нуля и обновляется по пассивному событию scroll без чтения стилей', async () => {
    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle');
    const Harness = defineComponent({
      setup() {
        const el = ref<HTMLElement | null>(null);
        const y = useScrollTop(el);
        return () => h('div', { ref: el, 'data-testid': 'scroller' }, String(y.value));
      },
    });
    const wrapper = mount(Harness);
    await nextTick();
    const el = wrapper.element as HTMLElement;
    expect(wrapper.text()).toBe('0');

    Object.defineProperty(el, 'scrollTop', { value: 120, configurable: true });
    el.dispatchEvent(new Event('scroll'));
    await nextTick();

    expect(wrapper.text()).toBe('120');
    expect(getComputedStyleSpy).not.toHaveBeenCalled();
    getComputedStyleSpy.mockRestore();
  });
});
