export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Высота едет от прежней к новой: то, что стоит под блоком, не прыгает. */
export function animateHeight(el: HTMLElement, from: number, to: number): Animation | undefined {
  if (from === to || prefersReducedMotion()) return undefined;
  return el.animate?.(
    [
      { height: `${from}px`, overflow: 'hidden' },
      { height: `${to}px`, overflow: 'hidden' },
    ],
    { duration: 280, easing: EASE_OUT },
  );
}
