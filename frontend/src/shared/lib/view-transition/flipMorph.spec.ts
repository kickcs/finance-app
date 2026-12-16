import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MORPH_OPTIONS,
  captureMorph,
  cardKeyframes,
  containKeyframes,
  playMorph,
} from './flipMorph';

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    width,
    height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function place(el: HTMLElement, r: DOMRect): void {
  el.getBoundingClientRect = () => r;
}

interface AnimateCall {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

function stubAnimate(finished: Promise<unknown> = Promise.resolve()) {
  const calls: AnimateCall[] = [];
  const cancel = vi.fn();
  const animate = vi.fn((keyframes: Keyframe[], options?: number | KeyframeAnimationOptions) => {
    calls.push({
      keyframes: keyframes as Keyframe[],
      options: (options ?? {}) as KeyframeAnimationOptions,
    });
    return { finished, cancel } as unknown as Animation;
  });
  HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
  return { animate, calls, cancel };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const nativeAnimate = HTMLElement.prototype.animate;

afterEach(() => {
  document.body.innerHTML = '';
  if (nativeAnimate) HTMLElement.prototype.animate = nativeAnimate;
  else delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
  vi.restoreAllMocks();
});

describe('containKeyframes', () => {
  it('contain: вписывает старый призрак в цель и новый в источник с центрированием', () => {
    const S = { x: 10, y: 20, width: 200, height: 40 };
    const T = { x: 50, y: 30, width: 100, height: 100 };

    expect(containKeyframes(S, T)).toEqual({
      old: [
        { transform: 'translate(10px, 20px) scale(1)', opacity: 1 },
        { transform: 'translate(50px, 70px) scale(0.5)', opacity: 0 },
      ],
      new: [
        { transform: 'translate(10px, 20px) scale(0.4)', opacity: 0 },
        { transform: 'translate(50px, 30px) scale(1)', opacity: 1 },
      ],
    });
  });

  it('contain: смещение нового призрака по вертикали учитывает высоту источника', () => {
    const S = { x: 0, y: 10, width: 100, height: 200 };
    const T = { x: 20, y: 30, width: 100, height: 100 };

    expect(containKeyframes(S, T).new).toEqual([
      { transform: 'translate(0px, 60px) scale(1)', opacity: 0 },
      { transform: 'translate(20px, 30px) scale(1)', opacity: 1 },
    ]);
  });

  it('защищает масштаб от нуля и NaN', () => {
    const result = containKeyframes(
      { x: 0, y: 0, width: 100, height: 0 },
      { x: 10, y: 10, width: 100, height: 100 },
    );
    const all = [...result.old, ...result.new].map((frame) => String(frame.transform));
    expect(all.every((transform) => transform.includes('scale(1)'))).toBe(true);
    expect(all.join(' ')).not.toMatch(/NaN|Infinity/);
  });
});

describe('cardKeyframes', () => {
  const S = { x: 10, y: 20, width: 100, height: 40 };
  const T = { x: 50, y: 30, width: 250, height: 120 };

  it('коробка растёт от источника к цели, а размер у неё — большая из сторон', () => {
    const { size, box, content } = cardKeyframes(S, T);

    expect(size).toEqual({ width: 250, height: 120 });
    expect(box[0]).toEqual({
      offset: 0,
      transform: `translate(10px, 20px) scale(0.4, ${40 / 120})`,
    });
    expect(box.at(-1)).toEqual({ offset: 1, transform: 'translate(50px, 30px) scale(1, 1)' });
    expect(content[0]).toEqual({ offset: 0, transform: 'scale(2.5, 3)' });
    expect(content.at(-1)).toEqual({ offset: 1, transform: 'scale(1, 1)' });
  });

  it('содержимое в каждом кадре компенсирует масштаб коробки', () => {
    const { box, content } = cardKeyframes(T, S, (t) => t);
    const scales = (transform: unknown) =>
      String(transform)
        .match(/scale\(([^,]+), ([^)]+)\)/)!
        .slice(1)
        .map(Number);

    expect(box.length).toBeGreaterThan(2);
    box.forEach((frame, i) => {
      const [bx, by] = scales(frame.transform);
      const [cx, cy] = scales(content[i].transform);
      expect(bx).toBeLessThanOrEqual(1);
      expect(by).toBeLessThanOrEqual(1);
      expect(bx * cx).toBeCloseTo(1);
      expect(by * cy).toBeCloseTo(1);
    });
    // Линейный прогресс: середина коробки — середина пути.
    const mid = box[box.length >> 1];
    expect(mid.offset).toBe(0.5);
    expect(String(mid.transform)).toContain('translate(30px, 25px)');
  });
});

describe('captureMorph', () => {
  it('прячет источники, поднимает fixed-слой и клонирует без id/data-testid', () => {
    const source = document.createElement('div');
    source.id = 'source-root';
    source.dataset.testid = 'source-test';
    source.style.color = 'rgb(1, 2, 3)';
    source.style.fontSize = '20px';
    source.innerHTML =
      '<span id="child" data-testid="child-test">Hello</span><img data-testid="pic" />';
    document.body.appendChild(source);
    const bounds = rect(12, 34, 100, 40);
    place(source, bounds);

    const expectedColor = getComputedStyle(source).color;
    const capture = captureMorph([{ part: 'amount', el: source }]);

    expect(source.style.visibility).toBe('hidden');
    expect(capture.sources).toHaveLength(1);
    expect(capture.sources[0]).toMatchObject({ part: 'amount', el: source, rect: bounds });

    const layer = document.querySelector('[data-morph-layer]') as HTMLElement;
    expect(layer).not.toBeNull();
    expect(layer.parentElement).toBe(document.body);
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.style.position).toBe('fixed');
    expect(layer.style.pointerEvents).toBe('none');
    expect(layer.style.zIndex).toBe('2147483000');
    expect(layer.style.overflow).toBe('hidden');

    const ghost = capture.sources[0].ghost;
    expect(ghost.parentElement).toBe(layer);
    expect(layer.children).toHaveLength(1);
    expect(ghost.style.width).toBe('100px');
    expect(ghost.style.height).toBe('40px');
    expect(ghost.style.transform).toBe('translate(12px, 34px)');
    expect(ghost.style.transformOrigin).toBe('0 0');
    expect(ghost.style.willChange).toBe('transform, opacity');
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(ghost.style.color).toBe(expectedColor);
    expect(ghost.style.fontSize).toBe('20px');

    expect(ghost.getAttribute('id')).toBeNull();
    expect(ghost.getAttribute('data-testid')).toBeNull();
    expect(ghost.querySelector('#child')).toBeNull();
    expect(ghost.querySelector('[data-testid]')).toBeNull();
    expect(ghost.textContent).toContain('Hello');
  });

  it('dispose убирает слой и возвращает прежние inline visibility и transition, повторный вызов безопасен', () => {
    const first = document.createElement('div');
    const second = document.createElement('div');
    second.style.visibility = 'visible';
    second.style.transition = 'opacity 1s';
    document.body.append(first, second);
    place(first, rect(0, 0, 10, 10));
    place(second, rect(10, 0, 10, 10));

    const capture = captureMorph([
      { part: 'title', el: first },
      { part: 'icon', el: second },
    ]);
    expect(first.style.visibility).toBe('hidden');
    expect(second.style.visibility).toBe('hidden');
    // Переход visibility оставил бы оригинал видимым под улетающим призраком.
    expect(second.style.transition).toBe('none');

    capture.dispose();
    capture.dispose();

    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(first.style.visibility).toBe('');
    expect(second.style.visibility).toBe('visible');
    expect(second.style.transition).toBe('opacity 1s');
  });
});

describe('playMorph', () => {
  let source: HTMLElement;
  let target: HTMLElement;
  const S = rect(10, 20, 100, 40);
  const T = rect(200, 100, 300, 160);

  beforeEach(() => {
    document.body.innerHTML = '';
    source = document.createElement('div');
    source.textContent = 'source';
    target = document.createElement('div');
    target.id = 'target-root';
    target.textContent = 'target';
    document.body.append(source, target);
    place(source, S);
    place(target, T);
  });

  it('прячет цель во время анимации и всё убирает по завершении', async () => {
    const { calls } = stubAnimate();

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map([['amount', target]]));

    expect(target.style.visibility).toBe('hidden');
    expect(source.style.visibility).toBe('hidden');
    const layer = document.querySelector('[data-morph-layer]') as HTMLElement;
    expect(layer.children).toHaveLength(2);

    expect(calls).toHaveLength(2);
    const frames = containKeyframes(S, T);
    expect(calls[0].keyframes).toEqual(frames.old);
    expect(calls[1].keyframes).toEqual(frames.new);
    for (const call of calls) {
      expect(call.options).toMatchObject({
        duration: MORPH_OPTIONS.duration,
        easing: MORPH_OPTIONS.easing,
        fill: 'both',
      });
    }

    // Новый призрак — клон цели, тоже без id и со стилями её прямоугольника.
    const newGhost = layer.children[1] as HTMLElement;
    expect(newGhost.getAttribute('id')).toBeNull();
    expect(newGhost.style.width).toBe('300px');
    expect(newGhost.style.height).toBe('160px');
    expect(newGhost.style.transform).toBe('translate(200px, 100px)');

    await expect(run.finished).resolves.toBeUndefined();
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(source.style.visibility).toBe('');
    expect(target.style.visibility).toBe('');
  });

  it('ждёт завершения всех анимаций', async () => {
    const pending = deferred<Animation>();
    stubAnimate(pending.promise);

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map([['amount', target]]));

    let resolved = false;
    void run.finished.then(() => (resolved = true));
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(document.querySelector('[data-morph-layer]')).not.toBeNull();

    pending.resolve({} as Animation);
    await run.finished;
    expect(resolved).toBe(true);
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
  });

  it('cancel сразу убирает слой, возвращает visibility и резолвит finished', async () => {
    stubAnimate(new Promise(() => {}));

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map([['amount', target]]));
    expect(target.style.visibility).toBe('hidden');

    run.cancel();
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(source.style.visibility).toBe('');
    expect(target.style.visibility).toBe('');

    await expect(run.finished).resolves.toBeUndefined();
    expect(() => run.cancel()).not.toThrow();
  });

  it('без animate сразу завершается тем же cleanup', async () => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map([['amount', target]]));

    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(source.style.visibility).toBe('');
    expect(target.style.visibility).toBe('');
    await expect(run.finished).resolves.toBeUndefined();
  });

  it('часть без цели гаснет на месте за fadeOutMs с ease-out', async () => {
    const { calls } = stubAnimate();

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map());

    expect(calls).toHaveLength(1);
    expect(calls[0].keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(calls[0].options).toMatchObject({
      duration: MORPH_OPTIONS.fadeOutMs,
      easing: 'ease-out',
      fill: 'both',
    });

    await run.finished;
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(source.style.visibility).toBe('');
  });

  it('card: оба призрака в обрезающей коробке, коробка и содержимое идут линейно по кадрам', async () => {
    const { calls } = stubAnimate();

    const capture = captureMorph([{ part: 'card', el: source }]);
    const oldGhost = capture.sources[0].ghost;
    const run = playMorph(capture, new Map([['card', target]]));

    const layer = document.querySelector('[data-morph-layer]') as HTMLElement;
    expect(layer.children).toHaveLength(1);
    const box = layer.children[0] as HTMLElement;
    expect(box.style.overflow).toBe('hidden');
    expect(box.style.borderRadius).toBe('0.75rem');
    expect(box.style.width).toBe('300px');
    expect(box.style.height).toBe('160px');
    const content = box.children[0] as HTMLElement;
    const ghosts = Array.from(content.children) as HTMLElement[];
    expect(ghosts[0]).toBe(oldGhost);
    expect(ghosts.map((ghost) => ghost.style.transform)).toEqual(['none', 'none']);
    expect(target.style.visibility).toBe('hidden');

    const frames = cardKeyframes(S, T);
    expect(calls.map((call) => call.keyframes)).toEqual([
      frames.box,
      frames.content,
      [{ opacity: 1 }, { opacity: 0 }],
      [{ opacity: 0 }, { opacity: 1 }],
    ]);
    expect(calls[0].options.easing).toBe('linear');
    expect(calls[1].options.easing).toBe('linear');
    expect(calls[2].options.easing).toBe(MORPH_OPTIONS.easing);

    await run.finished;
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(target.style.visibility).toBe('');
  });

  it('card: вложенные части летят поверх коробки, а в клонах карточки на их месте дыры', async () => {
    stubAnimate();
    const sourceCard = document.createElement('div');
    const sourceAmount = document.createElement('span');
    sourceCard.append(sourceAmount);
    const targetCard = document.createElement('div');
    const targetAmount = document.createElement('span');
    targetCard.append(targetAmount);
    document.body.append(sourceCard, targetCard);
    place(sourceCard, S);
    place(sourceAmount, rect(20, 30, 40, 10));
    place(targetCard, T);
    place(targetAmount, rect(220, 120, 80, 20));

    // Карточка первой — как регистрирует родителя директива при обновлении.
    const capture = captureMorph([
      { part: 'card', el: sourceCard },
      { part: 'amount', el: sourceAmount },
    ]);
    const layer = document.querySelector('[data-morph-layer]') as HTMLElement;
    const oldCard = capture.sources.find((source) => source.part === 'card')!.ghost;
    expect(layer.firstElementChild).toBe(oldCard);
    expect(oldCard.querySelector('span')!.style.visibility).toBe('hidden');

    const run = playMorph(
      capture,
      new Map([
        ['card', targetCard],
        ['amount', targetAmount],
      ]),
    );

    const box = layer.firstElementChild as HTMLElement;
    expect(box.contains(oldCard)).toBe(true);
    expect(layer.children).toHaveLength(3);
    const newCard = box.firstElementChild!.children[1] as HTMLElement;
    expect(newCard.style.visibility).toBe('');
    expect(newCard.querySelector('span')!.style.visibility).toBe('hidden');

    await run.finished;
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    for (const el of [sourceCard, sourceAmount, targetCard, targetAmount]) {
      expect(el.style.visibility).toBe('');
      expect(el.style.transition).toBe('');
    }
  });

  it('по уже освобождённому захвату ничего не играет', async () => {
    const { calls } = stubAnimate();

    const capture = captureMorph([{ part: 'amount', el: source }]);
    capture.dispose();
    const run = playMorph(capture, new Map([['amount', target]]));

    expect(calls).toHaveLength(0);
    expect(target.style.visibility).toBe('');
    await expect(run.finished).resolves.toBeUndefined();
  });

  it('не отклоняется, если анимация завершилась ошибкой', async () => {
    stubAnimate(Promise.reject(new Error('cancelled')));

    const capture = captureMorph([{ part: 'amount', el: source }]);
    const run = playMorph(capture, new Map([['amount', target]]));

    await expect(run.finished).resolves.toBeUndefined();
    expect(document.querySelector('[data-morph-layer]')).toBeNull();
    expect(target.style.visibility).toBe('');
  });
});
