import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { renderWithProviders, createTestRouter } from '@/test/test-utils';
import LiquidGlassBottomNav from './LiquidGlassBottomNav.vue';

vi.mock('@/shared/lib/haptics', () => ({ useHaptics: () => ({ trigger: vi.fn() }) }));

const Page = defineComponent({ setup: () => () => h('div') });

// Слоты по 100 px: 0 — главная, 1 — аналитика, 2 — «+», 3 — история, 4 — профиль.
const RECT = { left: 0, right: 500, width: 500, top: 700, bottom: 760, height: 60, x: 0, y: 700 };

let wrapper: VueWrapper;
let router: ReturnType<typeof createTestRouter>;

async function mountNav() {
  router = createTestRouter(
    ['/', '/analytics', '/history', '/profile'].map((path) => ({ path, component: Page })),
  );
  await router.push('/');
  wrapper = renderWithProviders(LiquidGlassBottomNav, { router, attachTo: document.body });
  await flushPromises();
  const nav = wrapper.find('nav').element as HTMLElement;
  nav.getBoundingClientRect = () => ({ ...RECT, toJSON: () => RECT }) as DOMRect;
  return {
    nav,
    lens: wrapper.find('.lens-track').element as HTMLElement,
    tab: (label: string) => wrapper.find(`button[aria-label="${label}"]`).element as HTMLElement,
  };
}

const pointer = (type: string, target: EventTarget, clientX: number, clientY = 730) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, clientX, clientY }),
  );

beforeEach(() => vi.restoreAllMocks());
afterEach(() => wrapper.unmount());

describe('LiquidGlassBottomNav: протяжка линзы', () => {
  it('протяжка с главной до истории открывает историю', async () => {
    const { nav, lens, tab } = await mountNav();

    pointer('pointerdown', tab('Главная'), 50);
    expect(nav.hasAttribute('data-lens-held')).toBe(true);
    pointer('pointermove', tab('Главная'), 360);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('3.1');
    pointer('pointerup', tab('Главная'), 360);
    await flushPromises();

    expect(nav.hasAttribute('data-lens-held')).toBe(false);
    expect(router.currentRoute.value.path).toBe('/history');
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('');
  });

  it('линза перепрыгивает «+», а не встаёт на него', async () => {
    const { lens, tab } = await mountNav();

    pointer('pointerdown', tab('Аналитика'), 150);
    pointer('pointermove', tab('Аналитика'), 230);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('1');
    pointer('pointermove', tab('Аналитика'), 260);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('3');
  });

  it('касание переходит click-ом кнопки, а линза ждёт его на нажатой вкладке', async () => {
    const { lens, tab } = await mountNav();
    const push = vi.spyOn(router, 'push');

    pointer('pointerdown', tab('Профиль'), 450);
    pointer('pointerup', tab('Профиль'), 452);
    expect(push).not.toHaveBeenCalled();
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('4');

    tab('Профиль').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await flushPromises();

    expect(push).toHaveBeenCalledTimes(1);
    expect(router.currentRoute.value.path).toBe('/profile');
  });

  it('касание без click возвращает линзу на активную вкладку', async () => {
    const { lens, tab } = await mountNav();
    vi.useFakeTimers();

    pointer('pointerdown', tab('Профиль'), 450);
    pointer('pointerup', tab('Профиль'), 452);
    vi.advanceTimersByTime(500);
    vi.useRealTimers();

    expect(lens.style.getPropertyValue('--lens-pos')).toBe('');
    expect(router.currentRoute.value.path).toBe('/');
  });

  it('click после протяжки не переходит второй раз', async () => {
    const { tab } = await mountNav();
    const push = vi.spyOn(router, 'push');

    pointer('pointerdown', tab('Главная'), 50);
    pointer('pointermove', tab('Главная'), 160);
    pointer('pointerup', tab('Главная'), 160);
    tab('Главная').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await flushPromises();

    expect(push).toHaveBeenCalledTimes(1);
    expect(router.currentRoute.value.path).toBe('/analytics');
  });

  it('клик с клавиатуры переходит без жеста', async () => {
    const { tab } = await mountNav();

    tab('Аналитика').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/analytics');
  });

  it('отменённый жест возвращает линзу и никуда не ведёт', async () => {
    const { nav, lens, tab } = await mountNav();

    pointer('pointerdown', tab('Главная'), 50);
    pointer('pointermove', tab('Главная'), 360);
    pointer('pointercancel', tab('Главная'), 360);
    await flushPromises();

    expect(nav.hasAttribute('data-lens-held')).toBe(false);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('');
    expect(router.currentRoute.value.path).toBe('/');
  });

  it('потеря захвата кнопкой не обрывает протяжку', async () => {
    const { nav, lens, tab } = await mountNav();

    pointer('pointerdown', tab('Главная'), 50);
    pointer('pointermove', tab('Главная'), 160);
    // Неявный захват касания у кнопки снимается, когда захват берёт панель; событие всплывает.
    pointer('lostpointercapture', tab('Главная'), 160);
    expect(nav.hasAttribute('data-lens-held')).toBe(true);
    pointer('pointermove', tab('Главная'), 360);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('3.1');

    pointer('lostpointercapture', nav, 360);
    expect(nav.hasAttribute('data-lens-held')).toBe(false);
  });

  it('касание мимо кнопки, в зазоре слота, переходит на отпускании', async () => {
    const { nav } = await mountNav();

    pointer('pointerdown', nav, 305);
    pointer('pointerup', nav, 306);
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/history');
  });

  it('нажатие на «+» не трогает линзу', async () => {
    const { nav, lens } = await mountNav();
    const add = wrapper.find('button[aria-label="Добавить"]').element as HTMLElement;

    pointer('pointerdown', add, 250);
    expect(nav.hasAttribute('data-lens-held')).toBe(false);
    expect(lens.style.getPropertyValue('--lens-pos')).toBe('');
  });

  it('палец, уведённый далеко от панели, отменяет касание', async () => {
    const { tab } = await mountNav();

    pointer('pointerdown', tab('История'), 350);
    pointer('pointerup', tab('История'), 352, 500);
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/');
  });
});
