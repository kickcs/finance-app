import { describe, it, expect, beforeEach } from 'vitest';
import type { RouteLocationNormalized } from 'vue-router';
import { createScrollBehavior } from './scrollBehavior';

let scrollX = 0;
let scrollY = 0;

function setWindowScroll(x: number, y: number) {
  scrollX = x;
  scrollY = y;
  window.dispatchEvent(new Event('scroll'));
}

const route = {} as RouteLocationNormalized;

describe('createScrollBehavior', () => {
  beforeEach(() => {
    scrollX = 0;
    scrollY = 0;
    Object.defineProperty(window, 'scrollX', { get: () => scrollX, configurable: true });
    Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true });
    window.dispatchEvent(new Event('scroll'));
  });

  it('не заказывает scrollTo, если окно уже в нуле', () => {
    const behavior = createScrollBehavior();
    expect(behavior(route, route, null)).toBe(false);
  });

  it('поднимает окно наверх, если оно было прокручено', () => {
    const behavior = createScrollBehavior();
    setWindowScroll(0, 240);
    expect(behavior(route, route, null)).toEqual({ top: 0 });
  });

  it('возвращает сохранённую позицию истории, когда окно не на месте', () => {
    const behavior = createScrollBehavior();
    setWindowScroll(0, 100);
    expect(behavior(route, route, { left: 0, top: 500 })).toEqual({ left: 0, top: 500 });
  });

  it('не повторяет прокрутку, если окно уже на сохранённой позиции', () => {
    const behavior = createScrollBehavior();
    setWindowScroll(0, 500);
    expect(behavior(route, route, { left: 0, top: 500 })).toBe(false);
  });
});
