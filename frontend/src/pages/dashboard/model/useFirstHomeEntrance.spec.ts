import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ref } from 'vue';
import type * as VueUse from '@vueuse/core';

// Композабл читает только `.value` — хватает простого объекта, доступного поднятому vi.mock.
const transitionName = vi.hoisted(() => ({ value: 'none' }));
vi.mock('@/app/router', () => ({ transitionName }));

describe('useFirstHomeEntrance', () => {
  beforeEach(() => {
    vi.resetModules();
    transitionName.value = 'none';
  });

  afterEach(() => {
    vi.doUnmock('@vueuse/core');
  });

  it('играет вход только при первом показе главной за сессию', async () => {
    const { useFirstHomeEntrance } = await import('./useFirstHomeEntrance');

    expect(useFirstHomeEntrance().value).toBe(true);
    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда на главную пришли слайдом — и не оставляет его на потом', async () => {
    transitionName.value = 'slide-tab-backward';
    const { useFirstHomeEntrance } = await import('./useFirstHomeEntrance');

    expect(useFirstHomeEntrance().value).toBe(false);
    transitionName.value = 'none';
    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда главная открылась морфом общего элемента', async () => {
    transitionName.value = 'shared';
    const { useFirstHomeEntrance } = await import('./useFirstHomeEntrance');

    expect(useFirstHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда система просит меньше движения', async () => {
    vi.doMock('@vueuse/core', async (importOriginal) => ({
      ...(await importOriginal<typeof VueUse>()),
      usePreferredReducedMotion: () => ref('reduce'),
    }));
    const { useFirstHomeEntrance } = await import('./useFirstHomeEntrance');

    expect(useFirstHomeEntrance().value).toBe(false);
  });
});
