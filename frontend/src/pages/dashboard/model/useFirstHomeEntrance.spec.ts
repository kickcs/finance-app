import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ref } from 'vue';
import type * as VueUse from '@vueuse/core';

import type { PageTransition } from '@/app/router';

// Вместо всего роутера — его модуль переходов: признак «слайд или морф» берём настоящий.
vi.mock('@/app/router', () => import('@/app/router/viewTransition'));

/** Флаг ставим через тот же замоканный модуль, что читает композабл. */
async function arriveWith(kind: PageTransition) {
  const { transitionName } = await import('@/app/router');
  transitionName.value = kind;
  return import('./useFirstHomeEntrance');
}

describe('useFirstHomeEntrance', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock('@vueuse/core');
  });

  it('играет вход только при первом показе главной за сессию', async () => {
    const { useFirstHomeEntrance } = await arriveWith('none');

    expect(useFirstHomeEntrance().value).toBe(true);
    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда на главную пришли слайдом — и не оставляет его на потом', async () => {
    const { useFirstHomeEntrance } = await arriveWith('slide-tab-backward');

    expect(useFirstHomeEntrance().value).toBe(false);
    const { transitionName } = await import('@/app/router');
    transitionName.value = 'none';
    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда главная открылась морфом общего элемента', async () => {
    const { useFirstHomeEntrance } = await arriveWith('shared');

    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда система просит меньше движения', async () => {
    vi.doMock('@vueuse/core', async (importOriginal) => ({
      ...(await importOriginal<typeof VueUse>()),
      usePreferredReducedMotion: () => ref('reduce'),
    }));
    const { useFirstHomeEntrance } = await arriveWith('none');

    expect(useFirstHomeEntrance().value).toBe(false);
  });
});
