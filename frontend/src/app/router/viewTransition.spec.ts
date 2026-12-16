import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
  activateSharedElement,
  armSharedElement,
  takeArmedSharedElement,
  vSharedElement,
  type SharedElementRef,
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
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof VueUse>()),
  usePreferredReducedMotion: () => reducedMotion,
}));

// Настоящий модуль общих элементов, но с записью вызовов — важен их порядок относительно старта перехода.
vi.mock('@/shared/lib/view-transition', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedElements>();
  return { ...actual, activateSharedElement: vi.fn(actual.activateSharedElement) };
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

const pageTransitionAttr = () => document.documentElement.dataset.pageTransition;

beforeEach(() => {
  setIsDesktopForTests(false);
  reducedMotion.value = 'no-preference';
  autoCapture = true;
  transitions.length = 0;
  startViewTransition.mockClear();
  vi.mocked(activateSharedElement).mockClear();
});

afterEach(async () => {
  await finishTransitions();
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

  it('без View Transitions слайд в оболочке остаётся, а вне её и морф — нет', async () => {
    const router = makeRouter();
    await router.push('/list');
    mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');
    expect(transitionName.value).toBe('slide-forward');
    finishCssSlide();

    await router.push('/welcome');
    expect(transitionName.value).toBe('none');
    expect(isPageTransitioning.value).toBe(false);
    expect(pageTransitionAttr()).toBeUndefined();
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

  it('общий элемент получает имя до старта перехода и теряет его после конца', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    mountShared({ id: 'debt-1', part: 'card' });

    armSharedElement('debt-1');
    await router.push('/detail/1');
    await flushPromises();

    expect(transitionName.value).toBe('shared');
    expect(activateSharedElement).toHaveBeenCalledWith('debt-1');
    const activatedAt = vi.mocked(activateSharedElement).mock.invocationCallOrder[0];
    expect(activatedAt).toBeLessThan(startViewTransition.mock.invocationCallOrder[0]);
    expect(activateSharedElement).not.toHaveBeenCalledWith(null);

    transitions[0].finish();
    await flushPromises();
    expect(activateSharedElement).toHaveBeenLastCalledWith(null);
  });

  it('без элемента на уходящей странице взведённый id не превращает переход в морф', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');

    armSharedElement('debt-1');
    await router.push('/detail/1');

    expect(transitionName.value).toBe('slide-forward');
    expect(activateSharedElement).not.toHaveBeenCalledWith('debt-1');
  });

  it('«назад» в приложении проигрывает морф в обратную сторону', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');
    unmountShared(listCard);
    mountShared({ id: 'debt-1', part: 'card' });
    await finishTransitions();
    vi.mocked(activateSharedElement).mockClear();

    requestBackTransition();
    router.back();
    await vi.waitFor(() => expect(startViewTransition).toHaveBeenCalledTimes(2));

    expect(transitionName.value).toBe('shared');
    expect(activateSharedElement).toHaveBeenCalledWith('debt-1');
    expect(vi.mocked(activateSharedElement).mock.invocationCallOrder[0]).toBeLessThan(
      startViewTransition.mock.invocationCallOrder[1],
    );
  });

  it('системный жест «назад» морф не повторяет — анимацию даёт сам браузер', async () => {
    supportViewTransitions();
    const router = makeRouter();
    await router.push('/list');
    const listCard = mountShared({ id: 'debt-1', part: 'card' });
    armSharedElement('debt-1');
    await router.push('/detail/1');
    unmountShared(listCard);
    mountShared({ id: 'debt-1', part: 'card' });
    await finishTransitions();

    window.dispatchEvent(new PopStateEvent('popstate'));
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/list'));

    expect(transitionName.value).toBe('none');
    expect(startViewTransition).toHaveBeenCalledOnce();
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
    expect(activateSharedElement).not.toHaveBeenCalledWith('account-1');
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
