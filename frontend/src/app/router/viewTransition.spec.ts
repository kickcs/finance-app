import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import {
  defineComponent,
  effectScope,
  nextTick,
  type DirectiveBinding,
  type ObjectDirective,
} from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import { flushPromises } from '@vue/test-utils';
import type * as VueUse from '@vueuse/core';
import type * as SharedElements from '@/shared/lib/view-transition';
import {
  armSharedElement,
  captureMorph,
  playMorph,
  takeArmedSharedElement,
  vSharedElement,
  type MorphCapture,
  type MorphRun,
  type SharedElementRef,
  type SharedPart,
} from '@/shared/lib/view-transition';
import { setIsDesktopForTests } from '@/shared/lib/platform/useIsDesktop';
import {
  finishCssSlide,
  installPageTransitions,
  isPageTransitioning,
  requestBackTransition,
  transitionName,
  usePageTransitionDone,
} from './viewTransition';

const reducedMotion = vi.hoisted(() => ({ value: 'no-preference' }));
const morphMocks = vi.hoisted(() => ({
  captureMorph: vi.fn(),
  playMorph: vi.fn(),
}));
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof VueUse>()),
  usePreferredReducedMotion: () => reducedMotion,
}));

// FLIP-анимации подменяем: в jsdom нет animate, а порядок захвата до смены страницы важен.
vi.mock('@/shared/lib/view-transition', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedElements>();
  return {
    ...actual,
    captureMorph: morphMocks.captureMorph,
    playMorph: morphMocks.playMorph,
  };
});

/** Переход браузера: колбэк зовётся после снимка старого состояния, конец анимации решает тест. */
class FakeTransition {
  readonly updateCallbackDone: Promise<void>;
  readonly ready: Promise<void>;
  readonly finished: Promise<void>;
  /** Пропуск до снимка всё равно зовёт колбэк — так велит спецификация. */
  readonly skipTransition = vi.fn(() => {
    this.capture();
    this.finish();
  });

  private readonly update: () => unknown;
  private captured = false;
  private resolveUpdate!: (result: unknown) => void;
  private endAnimation!: () => void;

  constructor(update: () => unknown) {
    this.update = update;
    this.updateCallbackDone = new Promise<unknown>((resolve) => {
      this.resolveUpdate = resolve;
    }).then(() => undefined);
    const animated = new Promise<void>((resolve) => {
      this.endAnimation = resolve;
    });
    this.ready = this.updateCallbackDone;
    this.finished = this.updateCallbackDone.then(() => animated);
  }

  capture() {
    if (this.captured) return;
    this.captured = true;
    this.resolveUpdate(this.update());
  }

  finish() {
    this.endAnimation();
  }
}

const transitions: FakeTransition[] = [];
let autoCapture = true;
const startViewTransition = vi.fn((update: () => unknown) => {
  const transition = new FakeTransition(update);
  transitions.push(transition);
  if (autoCapture) queueMicrotask(() => transition.capture());
  return transition;
});

function supportViewTransitions() {
  document.startViewTransition = startViewTransition as unknown as Document['startViewTransition'];
}

const Page = defineComponent({ render: () => null });

function makeRouter(): Router {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: Page,
        children: [
          { path: '', component: Page },
          { path: 'analytics', component: Page },
          { path: 'list', component: Page },
          { path: 'detail/:id', component: Page },
          { path: 'new', component: Page, meta: { desktopOverlay: true } },
        ],
      },
      { path: '/welcome', component: Page },
    ],
  });
  installPageTransitions(router);
  return router;
}

const directive = vSharedElement as ObjectDirective<HTMLElement, SharedElementRef>;
const mountedElements: HTMLElement[] = [];

/** Элемент страницы с `v-shared-element`; jsdom не считает раскладку, поэтому «видимость» подставляем. */
function mountShared(value: SharedElementRef): HTMLElement {
  const el = document.createElement('div');
  el.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
  document.body.append(el);
  directive.mounted?.(el, { value } as DirectiveBinding<SharedElementRef>, null as never, null);
  mountedElements.push(el);
  return el;
}

function unmountShared(el: HTMLElement) {
  directive.beforeUnmount?.(el, {} as DirectiveBinding<SharedElementRef>, null as never, null);
  el.remove();
}

/** Доигрывает все запущенные переходы. */
async function finishTransitions() {
  await flushPromises();
  transitions.forEach((transition) => transition.finish());
  await flushPromises();
}

const mockCaptureMorph = vi.mocked(captureMorph);
const mockPlayMorph = vi.mocked(playMorph);

type FakeCapture = MorphCapture & { dispose: Mock<() => void> };
type FakeRun = MorphRun & { cancel: Mock<() => void>; finish(): void };

let captures: FakeCapture[] = [];
let runs: FakeRun[] = [];

/** Захват-пустышка: маршруту нужны части с элементами, а анимаций в jsdom нет. */
function makeCapture(parts: SharedPart[]): FakeCapture {
  return {
    sources: parts.map(({ part, el }) => ({
      part,
      el,
      rect: new DOMRect(0, 0, 10, 10),
      ghost: document.createElement('div'),
    })),
    dispose: vi.fn(),
  };
}

/** Прогон-пустышка: тест сам решает, когда анимация закончится или будет отменена. */
function makeRun(): FakeRun {
  let settle!: () => void;
  const finished = new Promise<void>((resolve) => (settle = resolve));
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    settle();
  };
  return { finished, cancel: vi.fn(finish), finish };
}

const pageTransitionAttr = () => document.documentElement.dataset.pageTransition;

beforeEach(() => {
  setIsDesktopForTests(false);
  reducedMotion.value = 'no-preference';
  autoCapture = true;
  transitions.length = 0;
  startViewTransition.mockClear();
  captures = [];
  runs = [];
  mockCaptureMorph.mockReset();
  mockPlayMorph.mockReset();
  mockCaptureMorph.mockImplementation((parts: SharedPart[]) => {
    const capture = makeCapture(parts);
    captures.push(capture);
    return capture;
  });
  mockPlayMorph.mockImplementation(() => {
    const run = makeRun();
    runs.push(run);
    return run;
  });
});

afterEach(async () => {
  await finishTransitions();
  runs.forEach((run) => run.finish());
  await flushPromises();
  finishCssSlide();
  mountedElements.splice(0).forEach(unmountShared);
  takeArmedSharedElement();
  Reflect.deleteProperty(document, 'startViewTransition');
  setIsDesktopForTests(null);
});

describe('переходы между страницами', () => {
  it('слайд внутри оболочки играет CSS-переход AppShell, флаг снимает конец въезда', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    await router.push('/detail/1');
    await flushPromises();

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(transitionName.value).toBe('slide-forward');
    expect(pageTransitionAttr()).toBeUndefined();
    expect(isPageTransitioning.value).toBe(true);

    finishCssSlide();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('конец въезда прошлой страницы не снимает флаг навигации, что ещё грузится', async () => {
    const router = makeRouter();
    await router.push('/list');
    await router.push('/detail/1');
    let release!: () => void;
    router.beforeEach((to) =>
      to.path === '/detail/2' ? new Promise<void>((resolve) => (release = resolve)) : undefined,
    );

    const navigation = router.push('/detail/2');
    await vi.waitFor(() => expect(release).toBeDefined());
    finishCssSlide();
    expect(isPageTransitioning.value).toBe(true);

    release();
    await navigation;
    finishCssSlide();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('без View Transitions слайд в оболочке остаётся, а вне её — нет', async () => {
    const router = makeRouter();
    await router.push('/list');
    await router.push('/detail/1');
    expect(transitionName.value).toBe('slide-forward');
    finishCssSlide();

    await router.push('/welcome');
    expect(transitionName.value).toBe('none');
    expect(isPageTransitioning.value).toBe(false);
    expect(pageTransitionAttr()).toBeUndefined();
  });

  it('без View Transitions морф общего элемента всё равно играет FLIP', async () => {
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');

    expect(transitionName.value).toBe('shared');
    expect(mockCaptureMorph).toHaveBeenCalledOnce();

    unmountShared(listCard);
    mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());
    runs[0].finish();
    await flushPromises();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('при «уменьшить движение» перехода нет', async () => {
    supportViewTransitions();
    reducedMotion.value = 'reduce';
    const router = makeRouter();
    await router.push('/list');
    await router.push('/detail/1');

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(transitionName.value).toBe('none');
  });

  it('первая навигация идёт без перехода — уходить ещё не с чего', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('вне оболочки: навигация ждёт снимка старой страницы, атрибут вида живёт до конца анимации', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/welcome');

    autoCapture = false;
    const navigation = router.push('/list');
    await vi.waitFor(() => expect(startViewTransition).toHaveBeenCalledOnce());
    // Старая страница ещё на месте, пока браузер её не снял.
    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(pageTransitionAttr()).toBe('slide-forward');
    expect(document.documentElement.dataset.pageScope).toBe('document');

    transitions[0].capture();
    await navigation;
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/list');
    expect(transitionName.value).toBe('slide-forward');
    expect(isPageTransitioning.value).toBe(true);

    transitions[0].finish();
    await flushPromises();
    expect(pageTransitionAttr()).toBeUndefined();
    expect(document.documentElement.dataset.pageScope).toBeUndefined();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('вкладки нижней навигации меняются коротким сдвигом по направлению', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/analytics');
    await router.push('/');

    expect(transitionName.value).toBe('slide-tab-backward');
  });

  it('сорванная навигация пропускает переход и снимает флаг', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/welcome');
    router.beforeResolve((to) => to.path !== '/list');

    await router.push('/list');
    await flushPromises();

    expect(startViewTransition).toHaveBeenCalledOnce();
    expect(transitions[0].skipTransition).toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(isPageTransitioning.value).toBe(false);
    expect(pageTransitionAttr()).toBeUndefined();
  });

  it('новая навигация до снимка отменяет прежнюю вместе с её переходом', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/welcome');

    autoCapture = false;
    const first = router.push('/list');
    await vi.waitFor(() => expect(startViewTransition).toHaveBeenCalledOnce());
    const second = router.push('/detail/2');
    await vi.waitFor(() => expect(startViewTransition).toHaveBeenCalledTimes(2));
    transitions[1].capture();
    await Promise.all([first, second]);
    await flushPromises();

    expect(transitions[0].skipTransition).toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe('/detail/2');
    expect(pageTransitionAttr()).toBe('slide-forward');
  });

  it('смена одного query не обрывает идущую анимацию страницы', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/welcome');
    await router.push('/list');
    await flushPromises();

    await router.replace('/list?tab=history');
    await flushPromises();

    expect(transitions[0].skipTransition).not.toHaveBeenCalled();
    expect(startViewTransition).toHaveBeenCalledOnce();
    expect(isPageTransitioning.value).toBe(true);
  });

  it('морф общего элемента играет FLIP без View Transitions, а захват идёт до смены страницы', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });

    const pathAtCapture: string[] = [];
    mockCaptureMorph.mockImplementation((parts: SharedPart[]) => {
      pathAtCapture.push(router.currentRoute.value.path);
      const capture = makeCapture(parts);
      captures.push(capture);
      return capture;
    });

    armSharedElement('debt-1');
    await router.push('/detail/1');

    expect(transitionName.value).toBe('shared');
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(mockCaptureMorph).toHaveBeenCalledOnce();
    expect(mockCaptureMorph.mock.calls[0][0]).toEqual([{ part: 'card', el: listCard }]);
    expect(pathAtCapture).toEqual(['/list']);
    expect(captures[0].dispose).not.toHaveBeenCalled();

    unmountShared(listCard);
    const detailCard = mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());

    expect(mockPlayMorph.mock.calls[0][0]).toBe(captures[0]);
    expect([...mockPlayMorph.mock.calls[0][1].entries()]).toEqual([['card', detailCard]]);
    expect(runs[0].cancel).not.toHaveBeenCalled();
    expect(isPageTransitioning.value).toBe(true);

    runs[0].finish();
    await flushPromises();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('без элемента на уходящей странице взведённый id не превращает переход в морф', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');

    armSharedElement('debt-1');
    await router.push('/detail/1');

    expect(transitionName.value).toBe('slide-forward');
    expect(mockCaptureMorph).not.toHaveBeenCalled();
  });

  it('«назад» в приложении проигрывает морф в обратную сторону', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');

    unmountShared(listCard);
    const detailCard = mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());
    runs[0].finish();
    await flushPromises();
    mockCaptureMorph.mockClear();
    mockPlayMorph.mockClear();
    captures = [];
    runs = [];

    requestBackTransition();
    router.back();
    await vi.waitFor(() => expect(mockCaptureMorph).toHaveBeenCalledOnce());

    expect(transitionName.value).toBe('shared');
    expect(mockCaptureMorph.mock.calls[0][0]).toEqual([{ part: 'card', el: detailCard }]);

    unmountShared(detailCard);
    const listCardAgain = mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());
    expect(mockPlayMorph.mock.calls[0][0]).toBe(captures[0]);
    expect([...mockPlayMorph.mock.calls[0][1].entries()]).toEqual([['card', listCardAgain]]);

    runs[0].finish();
    await flushPromises();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('системный жест «назад» морф не повторяет', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');

    unmountShared(listCard);
    mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());
    runs[0].finish();
    await flushPromises();
    mockCaptureMorph.mockClear();
    mockPlayMorph.mockClear();

    window.dispatchEvent(new PopStateEvent('popstate'));
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/list'));

    expect(transitionName.value).toBe('none');
    expect(mockCaptureMorph).not.toHaveBeenCalled();
    expect(mockPlayMorph).not.toHaveBeenCalled();
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it('новая навигация во время морфа отменяет идущую анимацию', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');

    unmountShared(listCard);
    mountShared({ id: 'debt-1', part: 'card' });
    await vi.waitFor(() => expect(mockPlayMorph).toHaveBeenCalledOnce());

    await router.push('/analytics');
    await flushPromises();

    expect(runs[0].cancel).toHaveBeenCalledOnce();
    expect(captures[0].dispose).not.toHaveBeenCalled();
    expect(transitionName.value).toBe('slide-forward');
    expect(isPageTransitioning.value).toBe(true);

    finishCssSlide();
    expect(isPageTransitioning.value).toBe(false);
  });

  it('новая навигация до старта анимации освобождает захват морфа', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');

    await router.push('/analytics');
    await flushPromises();

    expect(mockCaptureMorph).toHaveBeenCalledOnce();
    expect(captures[0].dispose).toHaveBeenCalledOnce();
    expect(mockPlayMorph).not.toHaveBeenCalled();
    expect(runs).toHaveLength(0);
    expect(transitionName.value).toBe('slide-forward');

    // Дожидаемся таймаута целей: устаревший afterEach не должен запустить анимацию.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(mockPlayMorph).not.toHaveBeenCalled();

    finishCssSlide();
  });

  it('сорванная после захвата навигация освобождает морф и снимает флаг', async () => {
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    router.beforeResolve((to) => to.path !== '/detail/1');

    armSharedElement('debt-1');
    await router.push('/detail/1');
    await flushPromises();

    expect(mockCaptureMorph).toHaveBeenCalledOnce();
    expect(mockCaptureMorph.mock.calls[0][0]).toEqual([{ part: 'card', el: listCard }]);
    expect(captures[0].dispose).toHaveBeenCalledOnce();
    expect(mockPlayMorph).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe('/list');
    expect(isPageTransitioning.value).toBe(false);
  });

  it('ошибка в guard после захвата освобождает морф и снимает флаг', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = makeRouter();
    await router.push('/list');
    mountShared({ id: 'debt-1', part: 'card' });
    router.beforeResolve((to) => {
      if (to.path === '/detail/1') throw new Error('boom');
    });

    armSharedElement('debt-1');
    await expect(router.push('/detail/1')).rejects.toThrow('boom');
    await flushPromises();

    expect(captures[0].dispose).toHaveBeenCalledOnce();
    expect(mockPlayMorph).not.toHaveBeenCalled();
    expect(isPageTransitioning.value).toBe(false);
    expect(consoleError).toHaveBeenCalled();
  });

  it('на десктопе — кроссфейд, а взведённый id сгорает без морфа', async () => {
    supportViewTransitions();
    setIsDesktopForTests(true);
    const router = makeRouter();
    await router.push('/list');
    mountShared({ id: 'account-1', part: 'title' });

    armSharedElement('account-1');
    await router.push('/detail/1');

    expect(transitionName.value).toBe('fade');
    expect(mockCaptureMorph).not.toHaveBeenCalled();
    expect(takeArmedSharedElement()).toBeNull();
  });

  it('на десктопе открытие модалки-маршрута не запускает переход страницы', async () => {
    supportViewTransitions();
    setIsDesktopForTests(true);
    const router = makeRouter();
    await router.push('/list');
    await router.push('/new');

    expect(transitionName.value).toBe('none');
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(isPageTransitioning.value).toBe(false);
  });
});

describe('usePageTransitionDone', () => {
  afterEach(() => {
    isPageTransitioning.value = false;
  });

  it('защёлкивается концом перехода и не сбрасывается уходом со страницы', async () => {
    isPageTransitioning.value = true;
    const scope = effectScope();
    const done = scope.run(() => usePageTransitionDone())!;
    expect(done.value).toBe(false);

    isPageTransitioning.value = false;
    await nextTick();
    expect(done.value).toBe(true);

    isPageTransitioning.value = true;
    await nextTick();
    expect(done.value).toBe(true);
    scope.stop();
  });

  it('без перехода готово сразу', () => {
    const scope = effectScope();
    expect(scope.run(() => usePageTransitionDone())!.value).toBe(true);
    scope.stop();
  });
});
