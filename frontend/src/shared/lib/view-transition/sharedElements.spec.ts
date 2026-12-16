import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  defineComponent,
  h,
  withDirectives,
  type DirectiveBinding,
  type ObjectDirective,
} from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import {
  armSharedElement,
  takeArmedSharedElement,
  collectSharedElements,
  waitForSharedTargets,
  vSharedElement,
  type SharedElementRef,
} from './sharedElements';

interface PartSpec {
  id: string;
  part: string;
  hidden?: boolean;
}

const fakeRects = [
  {
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    top: 0,
    left: 0,
    right: 10,
    bottom: 10,
    toJSON: () => ({}),
  },
] as unknown as DOMRectList;

const wrappers: VueWrapper[] = [];

function mountParts(items: PartSpec[]) {
  const Comp = defineComponent({
    render: () =>
      h(
        'div',
        items.map((item) =>
          withDirectives(
            h('span', {
              'data-id': item.id,
              'data-part': item.part,
              ...(item.hidden ? { 'data-hidden': '1' } : {}),
            }),
            [[vSharedElement, { id: item.id, part: item.part } satisfies SharedElementRef]],
          ),
        ),
      ),
  });
  const wrapper = mount(Comp, { attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}

/** Захваченные части старой страницы; вне DOM, чтобы не мешать поиску целей. */
const sources = (...parts: string[]) =>
  parts.map((part) => ({ part, el: document.createElement('span') }));

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sharedElements', () => {
  it('взводит id, забирает его один раз и чтит TTL', () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    armSharedElement('debt-1');
    expect(takeArmedSharedElement()).toBe('debt-1');
    expect(takeArmedSharedElement()).toBeNull();

    armSharedElement('debt-2');
    now += 1499;
    expect(takeArmedSharedElement()).toBe('debt-2');

    armSharedElement('debt-3');
    now += 1500;
    expect(takeArmedSharedElement()).toBeNull();
  });

  it('собирает только видимые элементы, по одному на часть, первый зарегистрированный побеждает', () => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.hasAttribute('data-hidden') ? [] : fakeRects) as unknown as DOMRectList;
    });

    const wrapper = mountParts([
      { id: 'debt-1', part: 'amount' },
      { id: 'debt-1', part: 'amount' },
      { id: 'debt-1', part: 'title', hidden: true },
      { id: 'debt-1', part: 'icon', hidden: true },
      { id: 'debt-1', part: 'icon' },
      { id: 'debt-2', part: 'amount' },
    ]);
    const spans = wrapper.findAll('span').map((node) => node.element);

    const parts = collectSharedElements('debt-1');
    expect(parts.map(({ part, el }) => [part, el])).toEqual([
      ['amount', spans[0]],
      ['icon', spans[4]],
    ]);
  });

  it('ждёт цели и резолвится сразу, как только смонтированы все части', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(fakeRects);

    const pending = waitForSharedTargets('debt-1', sources('amount', 'title'), 1000);
    const wrapper = mountParts([
      { id: 'debt-1', part: 'amount' },
      { id: 'debt-1', part: 'title' },
    ]);

    const targets = await pending;
    const spans = wrapper.findAll('span').map((node) => node.element);
    expect([...targets.keys()].sort()).toEqual(['amount', 'title']);
    expect(targets.get('amount')).toBe(spans[0]);
    expect(targets.get('title')).toBe(spans[1]);
  });

  it('исключает захваченные источники, даже если они ещё видны в DOM', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(fakeRects);

    const oldPage = mountParts([{ id: 'debt-1', part: 'amount' }]);
    const source = oldPage.find('span').element;

    let settled = false;
    const pending = waitForSharedTargets('debt-1', [{ part: 'amount', el: source }], 1000);
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);

    const newPage = mountParts([{ id: 'debt-1', part: 'amount' }]);
    const target = newPage.find('span').element;
    const targets = await pending;

    expect(targets.get('amount')).toBe(target);
  });

  it('по таймауту резолвится с тем, что успело появиться', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(fakeRects);

    const wrapper = mountParts([{ id: 'debt-1', part: 'amount' }]);
    let settled = false;
    const pending = waitForSharedTargets('debt-1', sources('amount', 'title'), 50);
    void pending.then(() => (settled = true));

    await vi.advanceTimersByTimeAsync(49);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const targets = await pending;
    expect([...targets.keys()]).toEqual(['amount']);
    expect(targets.get('amount')).toBe(wrapper.find('span').element);
  });

  it('находит цель, ставшую видимой при перерисовке без смены значения', async () => {
    vi.useFakeTimers();
    const target = document.createElement('span');
    document.body.append(target);
    let visible = false;
    target.getClientRects = () => (visible ? fakeRects : ([] as unknown as DOMRectList));
    const binding = { value: { id: 'debt-1', part: 'amount' } };
    const directive = vSharedElement as ObjectDirective<HTMLElement, SharedElementRef>;
    directive.mounted?.(target, binding as DirectiveBinding<SharedElementRef>, null as never, null);

    let settled = false;
    const pending = waitForSharedTargets('debt-1', sources('amount'), 1000);
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);

    visible = true;
    directive.updated?.(
      target,
      binding as DirectiveBinding<SharedElementRef>,
      null as never,
      null as never,
    );
    const targets = await pending;

    expect(targets.get('amount')).toBe(target);
    directive.beforeUnmount?.(
      target,
      binding as DirectiveBinding<SharedElementRef>,
      null as never,
      null,
    );
    target.remove();
  });
});
