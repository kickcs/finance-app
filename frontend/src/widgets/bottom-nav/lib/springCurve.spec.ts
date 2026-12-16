import { describe, it, expect } from 'vitest';
import { springCurve } from './springCurve';

const values = (easing: string) => easing.slice('linear('.length, -1).split(', ').map(Number);

describe('springCurve', () => {
  it('записывает пружину в linear() от 0 до 1', () => {
    const { easing } = springCurve(1024, 58.9);
    const points = values(easing);
    expect(points[0]).toBe(0);
    expect(points.at(-1)).toBe(1);
    expect(Math.max(...points)).toBeLessThanOrEqual(1.01);
  });

  it('пружина без отскока не возвращается назад', () => {
    const points = values(springCurve(676, 47.8).easing);
    points.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(points[i] - 0.002));
  });

  it('жёсткая пружина успокаивается быстрее мягкой', () => {
    const ms = (duration: string) => parseInt(duration, 10);
    const stiff = ms(springCurve(2500, 94).duration);
    const soft = ms(springCurve(1024, 58.9).duration);
    expect(stiff).toBeLessThan(soft);
    expect(soft).toBeGreaterThan(150);
    expect(soft).toBeLessThan(400);
  });
});
