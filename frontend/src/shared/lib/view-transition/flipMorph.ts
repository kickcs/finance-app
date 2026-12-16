// FLIP-морф общих частей: клоны в fixed-слое летят только transform/opacity, чтобы WebKit
// анимировал их в Core Animation и анимация не замирала от работы main-thread.

export interface SharedPart {
  part: string;
  el: HTMLElement;
}

export interface MorphCapture {
  readonly sources: ReadonlyArray<SharedPart & { rect: DOMRect; ghost: HTMLElement }>;
  /** Убирает слой призраков и возвращает источники; повторный вызов ничего не делает. */
  dispose(): void;
}

export interface MorphOptions {
  duration: number;
  easing: string;
  /** Угасание части, у которой нет пары на новой странице. */
  fadeOutMs: number;
}

export interface MorphRun {
  /** Разрешается по концу всех анимаций или по отмене; не отклоняется. */
  readonly finished: Promise<void>;
  /** Обрывает сразу: убирает слой, возвращает цели и источники; повторный вызов ничего не делает. */
  cancel(): void;
}

export type RectLike = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;

export const MORPH_OPTIONS: MorphOptions = {
  duration: 320,
  easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
  fadeOutMs: 150,
};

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

interface CaptureState {
  layer: HTMLElement;
  restore: Map<HTMLElement, string>;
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

// Прячем через visibility, а не удаление: страница и её layout остаются на месте.
function hideElement(el: HTMLElement, restore: Map<HTMLElement, string>): void {
  if (!restore.has(el)) restore.set(el, el.style.visibility);
  el.style.visibility = 'hidden';
}

function restoreElements(restore: Map<HTMLElement, string>): void {
  restore.forEach((previous, el) => {
    el.style.visibility = previous;
  });
  restore.clear();
}

function createGhost(original: HTMLElement, rect: DOMRect, part: string): HTMLElement {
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
  ghost.style.transform = `translate(${rect.x}px, ${rect.y}px)`;

  // Карточка растёт в разы — клипуем её по скруглению, как это делал VT-снимок.
  if (part === 'card') {
    ghost.style.borderRadius = '0.75rem';
    ghost.style.overflow = 'hidden';
  }

  return ghost;
}

// Нулевая или NaN-сторона даёт бесконечный/битый масштаб — тогда оставляем элемент как есть.
function safeK(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function translate(x: number, y: number): string {
  return `translate(${x}px, ${y}px)`;
}

export function morphKeyframes(
  fit: 'contain' | 'card',
  S: RectLike,
  T: RectLike,
): { old: Keyframe[]; new: Keyframe[] } {
  // Карточка масштабируется по ширине с привязкой к левому верхнему углу: её контент не ужимается.
  if (fit === 'card') {
    const kOld = safeK(T.width / S.width);
    const kNew = safeK(S.width / T.width);
    return {
      old: [
        { transform: `${translate(S.x, S.y)} scale(1)`, opacity: 1 },
        { transform: `${translate(T.x, T.y)} scale(${kOld})`, opacity: 0 },
      ],
      new: [
        { transform: `${translate(S.x, S.y)} scale(${kNew})`, opacity: 0 },
        { transform: `${translate(T.x, T.y)} scale(1)`, opacity: 1 },
      ],
    };
  }

  // Остальные части вписываем целиком и центрируем по недостающей оси — без растяжения.
  const kOld = safeK(Math.min(T.height / S.height, T.width / S.width));
  const kNew = safeK(Math.min(S.height / T.height, S.width / T.width));
  const oldToY = T.y + (T.height - S.height * kOld) / 2;
  const newFromY = S.y + (S.height - T.height * kNew) / 2;
  return {
    old: [
      { transform: `${translate(S.x, S.y)} scale(1)`, opacity: 1 },
      { transform: `${translate(T.x, oldToY)} scale(${kOld})`, opacity: 0 },
    ],
    new: [
      { transform: `${translate(S.x, newFromY)} scale(${kNew})`, opacity: 0 },
      { transform: `${translate(T.x, T.y)} scale(1)`, opacity: 1 },
    ],
  };
}

/** До подмены страницы: меряет источники, кладёт поверх каждого клон в fixed-слое и прячет оригинал. */
export function captureMorph(parts: SharedPart[]): MorphCapture {
  const layer = createLayer();
  const state: CaptureState = { layer, restore: new Map(), disposed: false };
  const sources: Array<SharedPart & { rect: DOMRect; ghost: HTMLElement }> = [];

  for (const { part, el } of parts) {
    const rect = el.getBoundingClientRect();
    const ghost = createGhost(el, rect, part);
    layer.appendChild(ghost);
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

/** После монтирования новой страницы: каждая часть летит к цели с тем же именем части. */
export function playMorph(
  capture: MorphCapture,
  targets: ReadonlyMap<string, HTMLElement>,
  options: MorphOptions = MORPH_OPTIONS,
): MorphRun {
  const state = captureStates.get(capture);
  const layer = state?.layer ?? capture.sources[0]?.ghost.parentElement ?? null;
  const targetRestore = new Map<HTMLElement, string>();
  const animations: Animation[] = [];
  let done = false;
  let resolveFinished!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });

  const cleanup = () => {
    if (done) return;
    done = true;
    for (const animation of animations) {
      if (typeof animation.cancel === 'function') animation.cancel();
    }
    restoreElements(targetRestore);
    capture.dispose();
    resolveFinished();
  };

  // В jsdom нет WAAPI — анимации не будет, но слой и скрытые элементы должны сразу исчезнуть.
  if (typeof HTMLElement.prototype.animate !== 'function') {
    cleanup();
    return { finished, cancel: cleanup };
  }

  for (const source of capture.sources) {
    const target = targets.get(source.part);

    // Части без пары на новой странице просто гаснут на месте, не дожидаясь страницы.
    if (!target) {
      animations.push(
        source.ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: options.fadeOutMs,
          easing: 'ease-out',
          fill: 'both',
        }),
      );
      continue;
    }

    const targetRect = target.getBoundingClientRect();
    const fit = source.part === 'card' ? 'card' : 'contain';
    const frames = morphKeyframes(fit, source.rect, targetRect);

    // Новый призрак снимаем до скрытия цели, чтобы скопированные стили и картинки были живыми.
    const newGhost = createGhost(target, targetRect, source.part);
    layer?.appendChild(newGhost);
    hideElement(target, targetRestore);

    animations.push(
      source.ghost.animate(frames.old, {
        duration: options.duration,
        easing: options.easing,
        fill: 'both',
      }),
      newGhost.animate(frames.new, {
        duration: options.duration,
        easing: options.easing,
        fill: 'both',
      }),
    );
  }

  const settled = animations.map((animation) =>
    animation.finished ? animation.finished.catch(() => undefined) : Promise.resolve(),
  );
  void Promise.all(settled).then(cleanup);

  return { finished, cancel: cleanup };
}
