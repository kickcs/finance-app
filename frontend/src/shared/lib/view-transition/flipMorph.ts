// FLIP-морф общих частей: клоны в fixed-слое анимируют только transform и opacity — такая
// анимация не замирает, пока монтируется новая страница.

export interface SharedPart {
  part: string;
  el: HTMLElement;
}

export type CapturedPart = SharedPart & { rect: DOMRect; ghost: HTMLElement };

export interface MorphCapture {
  readonly sources: ReadonlyArray<CapturedPart>;
  /** Убирает слой призраков и возвращает источники; повторный вызов ничего не делает. */
  dispose(): void;
}

export interface MorphRun {
  /** Разрешается по концу всех анимаций или по отмене; не отклоняется. */
  readonly finished: Promise<void>;
  /** Обрывает сразу: убирает слой, возвращает цели и источники; повторный вызов ничего не делает. */
  cancel(): void;
}

export type RectLike = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;

const EASING_POINTS = [0.32, 0.72, 0, 1] as const;

export const MORPH_OPTIONS = {
  duration: 320,
  easing: `cubic-bezier(${EASING_POINTS.join(', ')})`,
  /** Угасание части, у которой нет пары на новой странице. */
  fadeOutMs: 150,
} as const;

// Кадров у коробки карточки: обратный масштаб нелинеен, между кадрами он бы «плыл».
const CARD_STEPS = 20;

// Слой должен перекрывать стекло навигации, тосты и модалки, но быть прозрачным для тапов.
const LAYER_Z_INDEX = '2147483000';

// Наследуемые стили текста, которые иначе потеряются вне исходных предков клона.
const INHERITED_PROPERTIES = [
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-transform',
  'text-align',
  'white-space',
  'font-variant-numeric',
  'font-feature-settings',
  '-webkit-font-smoothing',
] as const;

type InlineStyles = Map<HTMLElement, { visibility: string; transition: string }>;

interface CaptureState {
  layer: HTMLElement;
  restore: InlineStyles;
  disposed: boolean;
}

const captureStates = new WeakMap<MorphCapture, CaptureState>();

function createLayer(): HTMLElement {
  const layer = document.createElement('div');
  layer.setAttribute('data-morph-layer', '');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = `position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:${LAYER_Z_INDEX}`;
  return layer;
}

// id и data-testid в поддереве дали бы дубли в DOM, пока призрак живёт поверх страницы.
function stripIdentifiers(root: HTMLElement): void {
  root.removeAttribute('id');
  root.removeAttribute('data-testid');
  root.querySelectorAll('[id], [data-testid]').forEach((node) => {
    node.removeAttribute('id');
    node.removeAttribute('data-testid');
  });
}

// Прячем через visibility, а не удаление: страница и её layout остаются на месте. Переход
// снимаем: с `transition-all` карточка гасла бы ещё 150 мс, пока её призрак уже летит.
function hideElement(el: HTMLElement, restore: InlineStyles): void {
  if (!restore.has(el)) {
    restore.set(el, { visibility: el.style.visibility, transition: el.style.transition });
  }
  el.style.transition = 'none';
  el.style.visibility = 'hidden';
}

function restoreElements(restore: InlineStyles): void {
  restore.forEach((previous, el) => {
    el.style.visibility = previous.visibility;
  });
  // Переход — после пересчёта стиля: иначе `transition-all` сыграл бы visibility и спрятал оригинал ещё на кадр.
  restore.forEach((_, el) => void getComputedStyle(el).visibility);
  restore.forEach((previous, el) => {
    el.style.transition = previous.transition;
  });
  restore.clear();
}

function createGhost(original: HTMLElement, rect: DOMRect): HTMLElement {
  const computed = getComputedStyle(original);
  const ghost = original.cloneNode(true) as HTMLElement;
  stripIdentifiers(ghost);
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');

  for (const prop of INHERITED_PROPERTIES) {
    const value = computed.getPropertyValue(prop);
    if (value) ghost.style.setProperty(prop, value);
  }

  ghost.style.position = 'absolute';
  ghost.style.left = '0';
  ghost.style.top = '0';
  ghost.style.margin = '0';
  ghost.style.boxSizing = 'border-box';
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.maxWidth = 'none';
  ghost.style.maxHeight = 'none';
  ghost.style.transformOrigin = '0 0';
  ghost.style.willChange = 'transform, opacity';
  // Классы клона несут и переходы: перенос в коробку карточки сдвинул бы его плавно, а не сразу.
  ghost.style.transition = 'none';
  ghost.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  return ghost;
}

// Нулевая или NaN-сторона даёт бесконечный/битый масштаб — тогда оставляем элемент как есть.
function safeScale(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function translate(x: number, y: number): string {
  return `translate(${x}px, ${y}px)`;
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** Прогресс CSS `cubic-bezier` во времени `t`: кадры коробки считаются в JS и играются линейно. */
function cubicBezier([x1, y1, x2, y2]: readonly number[]): (t: number) => number {
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let s = t;
    for (let i = 0; i < 24; i++) {
      s = (lo + hi) / 2;
      if (at(x1, x2, s) < t) lo = s;
      else hi = s;
    }
    return at(y1, y2, s);
  };
}

const morphProgress = cubicBezier(EASING_POINTS);

/** Текст и иконки: призрак вписывается в другую сторону целиком, по вертикали — по центру. */
export function containKeyframes(
  from: RectLike,
  to: RectLike,
): { old: Keyframe[]; new: Keyframe[] } {
  const oldScale = safeScale(Math.min(to.height / from.height, to.width / from.width));
  const newScale = safeScale(Math.min(from.height / to.height, from.width / to.width));
  const oldToY = to.y + (to.height - from.height * oldScale) / 2;
  const newFromY = from.y + (from.height - to.height * newScale) / 2;
  return {
    old: [
      { transform: `${translate(from.x, from.y)} scale(1)`, opacity: 1 },
      { transform: `${translate(to.x, oldToY)} scale(${oldScale})`, opacity: 0 },
    ],
    new: [
      { transform: `${translate(from.x, newFromY)} scale(${newScale})`, opacity: 0 },
      { transform: `${translate(to.x, to.y)} scale(1)`, opacity: 1 },
    ],
  };
}

/**
 * Карточка: обрезающая коробка растёт от `from` к `to`, а содержимое обратным масштабом держит
 * натуральную величину — строка раскрывается в шапку без растяжения текста. Коробка размером
 * с большую из сторон, чтобы её масштаб не превышал 1 и не раздувал скругление.
 */
export function cardKeyframes(
  from: RectLike,
  to: RectLike,
  progress: (t: number) => number = morphProgress,
): { size: { width: number; height: number }; box: Keyframe[]; content: Keyframe[] } {
  const size = {
    width: Math.max(from.width, to.width),
    height: Math.max(from.height, to.height),
  };
  const box: Keyframe[] = [];
  const content: Keyframe[] = [];
  for (let i = 0; i <= CARD_STEPS; i++) {
    const offset = i / CARD_STEPS;
    const p = progress(offset);
    const scaleX = safeScale(lerp(from.width, to.width, p) / size.width);
    const scaleY = safeScale(lerp(from.height, to.height, p) / size.height);
    const at = translate(lerp(from.x, to.x, p), lerp(from.y, to.y, p));
    box.push({ offset, transform: `${at} scale(${scaleX}, ${scaleY})` });
    content.push({ offset, transform: `scale(${1 / scaleX}, ${1 / scaleY})` });
  }
  return { size, box, content };
}

const CARD_PART = 'card';

/** До подмены страницы: меряет источники, кладёт поверх каждого клон в fixed-слое и прячет оригинал. */
export function captureMorph(parts: SharedPart[]): MorphCapture {
  const layer = createLayer();
  const state: CaptureState = { layer, restore: new Map(), disposed: false };
  const sources: CapturedPart[] = [];

  // Карточку снимаем последней и кладём под остальных: вложенные части в её клоне — дыры,
  // их рисуют свои летящие призраки, как было с View Transitions.
  const ordered = [
    ...parts.filter(({ part }) => part !== CARD_PART),
    ...parts.filter(({ part }) => part === CARD_PART),
  ];
  for (const { part, el } of ordered) {
    const rect = el.getBoundingClientRect();
    const ghost = createGhost(el, rect);
    if (part === CARD_PART) layer.prepend(ghost);
    else layer.append(ghost);
    hideElement(el, state.restore);
    sources.push({ part, el, rect, ghost });
  }

  document.body.appendChild(layer);

  const capture: MorphCapture = {
    sources,
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      layer.remove();
      restoreElements(state.restore);
    },
  };
  captureStates.set(capture, state);
  return capture;
}

const ABSOLUTE_AT_ORIGIN =
  'position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform';

/** Коробка карточки: оба призрака встают в её левый верхний угол в натуральную величину. */
function mountCardBox(
  layer: HTMLElement,
  ghosts: [HTMLElement, HTMLElement],
  size: { width: number; height: number },
): { box: HTMLElement; content: HTMLElement } {
  const box = document.createElement('div');
  box.style.cssText = `${ABSOLUTE_AT_ORIGIN};width:${size.width}px;height:${size.height}px;overflow:hidden;border-radius:0.75rem`;
  const content = document.createElement('div');
  content.style.cssText = ABSOLUTE_AT_ORIGIN;
  for (const ghost of ghosts) ghost.style.transform = 'none';
  content.append(...ghosts);
  box.append(content);
  layer.prepend(box);
  return { box, content };
}

/** После монтирования новой страницы: каждая часть летит к цели с тем же именем части. */
export function playMorph(
  capture: MorphCapture,
  targets: ReadonlyMap<string, HTMLElement>,
): MorphRun {
  const state = captureStates.get(capture);
  const targetRestore: InlineStyles = new Map();
  const animations: Animation[] = [];
  let done = false;
  let resolveFinished!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });

  const cleanup = () => {
    if (done) return;
    done = true;
    for (const animation of animations) animation.cancel();
    restoreElements(targetRestore);
    capture.dispose();
    resolveFinished();
  };

  // В jsdom нет WAAPI — анимации не будет, но слой и скрытые элементы должны сразу исчезнуть.
  if (!state || state.disposed || typeof HTMLElement.prototype.animate !== 'function') {
    cleanup();
    return { finished, cancel: cleanup };
  }

  const timing: KeyframeAnimationOptions = {
    duration: MORPH_OPTIONS.duration,
    easing: MORPH_OPTIONS.easing,
    fill: 'both',
  };

  // Сначала все замеры, потом записи: чередование заставило бы новую страницу пересчитывать раскладку.
  const pairs = capture.sources.flatMap((source) => {
    const target = targets.get(source.part);
    return target ? [{ source, target, rect: target.getBoundingClientRect() }] : [];
  });
  const card = pairs.find((pair) => pair.source.part === CARD_PART);
  const flying = pairs.filter((pair) => pair !== card);
  const flyingGhosts = flying.map((pair) => createGhost(pair.target, pair.rect));
  for (const pair of flying) hideElement(pair.target, targetRestore);
  // Клон карточки — после скрытия вложенных целей: на их месте в нём дыры, как и в старом.
  const cardGhost = card && createGhost(card.target, card.rect);
  if (card) hideElement(card.target, targetRestore);

  // Части без пары на новой странице просто гаснут на месте, не дожидаясь страницы.
  for (const source of capture.sources) {
    if (targets.has(source.part)) continue;
    animations.push(
      source.ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: MORPH_OPTIONS.fadeOutMs,
        easing: 'ease-out',
        fill: 'both',
      }),
    );
  }

  flying.forEach((pair, i) => {
    const frames = containKeyframes(pair.source.rect, pair.rect);
    state.layer.appendChild(flyingGhosts[i]);
    animations.push(
      pair.source.ghost.animate(frames.old, timing),
      flyingGhosts[i].animate(frames.new, timing),
    );
  });

  if (card && cardGhost) {
    const frames = cardKeyframes(card.source.rect, card.rect);
    const { box, content } = mountCardBox(state.layer, [card.source.ghost, cardGhost], frames.size);
    // Прогресс уже заложен в кадры коробки: им нужна линейная шкала, а не кривая поверх.
    const linear: KeyframeAnimationOptions = { ...timing, easing: 'linear' };
    animations.push(
      box.animate(frames.box, linear),
      content.animate(frames.content, linear),
      card.source.ghost.animate([{ opacity: 1 }, { opacity: 0 }], timing),
      cardGhost.animate([{ opacity: 0 }, { opacity: 1 }], timing),
    );
  }

  const settled = animations.map((animation) => animation.finished.catch(() => undefined));
  void Promise.all(settled).then(cleanup);

  return { finished, cancel: cleanup };
}
