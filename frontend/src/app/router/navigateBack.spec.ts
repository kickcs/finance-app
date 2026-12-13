import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { router, navigateBack, transitionName } from './index';
import { setIsDesktopForTests } from '@/shared/lib/platform/useIsDesktop';

// Префетч страниц после готовности роутера грузил бы чанки уже после конца теста.
vi.mock('./prefetchTargets', () => ({
  getPrefetchTargets: () => ({ primary: [], secondary: [], load: () => {} }),
}));

/** Браузер с View Transitions: колбэк обновления зовётся после снимка, анимация заканчивается сразу. */
function stubViewTransitions() {
  document.startViewTransition = ((update: () => Promise<void>) => {
    const updateCallbackDone = Promise.resolve().then(update);
    return {
      updateCallbackDone,
      ready: updateCallbackDone,
      finished: updateCallbackDone,
      skipTransition: () => {},
    };
  }) as unknown as Document['startViewTransition'];
}

/** Ждём, пока popstate от `history.back()` доведёт навигацию роутера до конца. */
function nextNavigation() {
  return new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
}

describe('переход «назад» на телефоне', () => {
  beforeAll(async () => {
    setIsDesktopForTests(false);
    stubViewTransitions();
    await router.push('/welcome');
    await router.push('/shared/demo');
  });

  afterAll(() => {
    setIsDesktopForTests(null);
    Reflect.deleteProperty(document, 'startViewTransition');
  });

  it('кнопка «назад» в приложении уводит слайдом, хотя router.back() идёт через popstate', async () => {
    const done = nextNavigation();
    navigateBack();
    await done;

    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(transitionName.value).toBe('slide-back');
  });

  it('системный жест «назад» идёт без перехода — анимацию даёт сам браузер', async () => {
    await router.push('/shared/demo');

    const done = nextNavigation();
    window.history.back();
    await done;

    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(transitionName.value).toBe('none');
  });
});
