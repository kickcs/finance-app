import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { SheetSearch, UOverlay } from '.';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

const Host = defineComponent({
  components: { SheetSearch, UOverlay },
  setup: () => ({ query: ref(''), expanded: ref(false) }),
  template: `
    <UOverlay :model-value="true" title="Люди" :fill="expanded">
      <SheetSearch v-model="query" v-model:expanded="expanded" placeholder="Поиск" />
    </UOverlay>
  `,
});

const sheet = () => document.body.querySelector<HTMLElement>('[data-testid="overlay-sheet"]')!;

describe('SheetSearch', () => {
  let wrapper: VueWrapper | undefined;

  afterEach(() => {
    wrapper?.unmount();
    setIsDesktopForTests(null);
    document.body.innerHTML = '';
  });

  it('шторка встаёт на всю высоту раньше, чем поле получает фокус', async () => {
    setIsDesktopForTests(false);
    wrapper = mount(Host, { attachTo: document.body });
    await flushPromises();
    expect(sheet().style.top).toBe('');

    let topAtFocus: string | undefined;
    const input = sheet().querySelector('input')!;
    input.addEventListener('focus', () => (topAtFocus = sheet().style.top));

    sheet().querySelector<HTMLElement>('[data-testid="sheet-search-start"]')!.click();
    await flushPromises();

    expect(document.activeElement).toBe(input);
    expect(topAtFocus).toContain('safe-area-inset-top');
  });
});
