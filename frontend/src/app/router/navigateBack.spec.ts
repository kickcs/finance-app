import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { router, navigateBack, transitionName } from './index';
import { setIsDesktopForTests } from '@/shared/lib/platform/useIsDesktop';

// Префетч страниц после готовности роутера грузил бы чанки уже после конца теста.
vi.mock('./prefetchTargets', () => ({
  getPrefetchTargets: () => ({ primary: [], secondary: [], load: () => {} }),
}));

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
    await router.push('/welcome');
    await router.push('/shared/demo');
  });

  afterAll(() => {
    setIsDesktopForTests(null);
  });

  it('кнопка «назад» в приложении уводит слайдом, хотя router.back() идёт через popstate', async () => {
    const done = nextNavigation();
    navigateBack();
    await done;

    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(transitionName.value).toBe('slide-back');
  });

  it('системный жест «назад» идёт без анимации — её даёт сам браузер', async () => {
    await router.push('/shared/demo');

    const done = nextNavigation();
    window.history.back();
    await done;

    expect(router.currentRoute.value.path).toBe('/welcome');
    expect(transitionName.value).toBe('none');
  });
});
