export interface SpringCurve {
  /** CSS `linear()` с кривой пружины. */
  easing: string;
  /** Время, за которое пружина успокаивается, в CSS-единицах. */
  duration: string;
}

const STEP = 0.001;
const SETTLED = 0.001;
const SAMPLE_EVERY = 0.008;

/**
 * Пружина единичной массы без начальной скорости, записанная в `linear()`: так её проигрывает
 * композитор CSS-перехода, а не requestAnimationFrame в главном потоке.
 */
export function springCurve(stiffness: number, damping: number): SpringCurve {
  const progress: number[] = [0];
  let offset = 1;
  let velocity = 0;
  const calm = SETTLED * Math.sqrt(stiffness);
  while (Math.abs(offset) > SETTLED || Math.abs(velocity) > calm) {
    velocity += (-stiffness * offset - damping * velocity) * STEP;
    offset += velocity * STEP;
    progress.push(1 - offset);
  }

  const seconds = (progress.length - 1) * STEP;
  const count = Math.max(2, Math.ceil(seconds / SAMPLE_EVERY) + 1);
  const points = Array.from({ length: count }, (_, i) => {
    if (i === 0) return '0';
    if (i === count - 1) return '1';
    const value = progress[Math.round((i / (count - 1)) * (progress.length - 1))];
    return String(Math.round(value * 1000) / 1000);
  });

  return { easing: `linear(${points.join(', ')})`, duration: `${Math.round(seconds * 1000)}ms` };
}
