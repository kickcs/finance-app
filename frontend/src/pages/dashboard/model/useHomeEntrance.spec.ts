import { describe, it, expect, beforeEach, vi } from 'vitest';
import type * as VueUse from '@vueuse/core';

describe('useHomeEntrance', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('играет вход только при первом монтаже главной за сессию', async () => {
    const { useHomeEntrance } = await import('./useHomeEntrance');

    expect(useHomeEntrance().value).toBe(true);
    expect(useHomeEntrance().value).toBe(false);
  });

  it('не играет вход, когда система просит меньше движения', async () => {
    vi.doMock('@vueuse/core', async (importOriginal) => {
      const { ref } = await import('vue');
      return {
        ...(await importOriginal<typeof VueUse>()),
        usePreferredReducedMotion: () => ref('reduce'),
      };
    });
    const { useHomeEntrance } = await import('./useHomeEntrance');

    expect(useHomeEntrance().value).toBe(false);
    vi.doUnmock('@vueuse/core');
  });
});
