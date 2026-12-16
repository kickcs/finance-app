import type { Directive } from 'vue';
import { promiseTimeout } from '@vueuse/core';
import type { SharedPart } from './flipMorph';

/** `id` — сущность (`debt-<uuid>`), `part` — её часть (`avatar`, `amount`). Пара `id + part` должна совпасть на обеих страницах. */
export interface SharedElementRef {
  id: string;
  part: string;
}

/** Клик и старт навигации разделяет загрузка чанка; дольше — значит, навигация уже не та. */
const ARM_TTL_MS = 1500;

/** Картинку, не успевшую декодироваться, клон покажет пустой; дольше ждать нельзя — анимация уже идёт. */
const IMAGE_DECODE_TIMEOUT_MS = 100;

const registry = new Map<HTMLElement, SharedElementRef>();
const waiters = new Set<() => void>();
let armed: { id: string; at: number } | null = null;

const isVisible = (el: HTMLElement) => el.getClientRects().length > 0;

function notifyWaiters() {
  for (const notify of [...waiters]) notify();
}

/** Видимые элементы сущности по частям, первый зарегистрированный на часть побеждает. */
function visibleByPart(id: string, exclude?: ReadonlySet<HTMLElement>): Map<string, HTMLElement> {
  const found = new Map<string, HTMLElement>();
  registry.forEach((entry, el) => {
    if (entry.id !== id || exclude?.has(el) || found.has(entry.part)) return;
    if (!isVisible(el)) return;
    found.set(entry.part, el);
  });
  return found;
}

/** Вызывать по тапу на карточку прямо перед `router.push`: следующий переход станет переходом с общим элементом. */
export function armSharedElement(id: string): void {
  armed = { id, at: Date.now() };
}

/** Для движка переходов: забирает взведённый id, если он ещё свежий. */
export function takeArmedSharedElement(): string | null {
  const current = armed;
  armed = null;
  return current && Date.now() - current.at < ARM_TTL_MS ? current.id : null;
}

/** Есть ли сейчас в DOM элемент сущности `id` — без него переход с общим элементом не нужен. */
export function hasSharedElement(id: string): boolean {
  for (const entry of registry.values()) if (entry.id === id) return true;
  return false;
}

/** Части сущности `id`, видимые сейчас на экране: скрытый элемент в полёт не попадёт, и пары у него не будет. */
export function collectSharedElements(id: string): SharedPart[] {
  return Array.from(visibleByPart(id), ([part, el]) => ({ part, el }));
}

/**
 * Ждёт пары захваченным частям на новой странице: список счетов рисует строки тиком позже
 * (асинхронный draggable). Сами источники исключаются — они ещё в DOM, пока старая страница уходит.
 */
export function waitForSharedTargets(
  id: string,
  sources: readonly SharedPart[],
  timeoutMs: number,
): Promise<Map<string, HTMLElement>> {
  const wanted = new Set(sources.map((source) => source.part));
  const exclude = new Set(sources.map((source) => source.el));
  const pick = () => {
    const found = new Map<string, HTMLElement>();
    visibleByPart(id, exclude).forEach((el, part) => {
      if (wanted.has(part)) found.set(part, el);
    });
    return found;
  };
  const allFound = (found: Map<string, HTMLElement>) => {
    for (const part of wanted) if (!found.has(part)) return false;
    return true;
  };

  const initial = pick();
  if (allFound(initial)) return Promise.resolve(initial);

  return new Promise<Map<string, HTMLElement>>((resolve) => {
    const settle = (result?: Map<string, HTMLElement>) => {
      waiters.delete(check);
      resolve(result ?? pick());
    };
    const check = () => {
      const found = pick();
      if (allFound(found)) settle(found);
    };
    waiters.add(check);
    void promiseTimeout(timeoutMs).then(() => settle());
  });
}

/** Ждёт декодирования картинок: иконки валют грузятся лениво, и клон успел бы быть пустым. */
export async function decodeImages(elements: Iterable<HTMLElement>): Promise<void> {
  const images: HTMLImageElement[] = [];
  for (const el of elements) {
    if (el instanceof HTMLImageElement) images.push(el);
    images.push(...el.querySelectorAll('img'));
  }
  if (images.length === 0) return;
  await Promise.race([
    Promise.allSettled(
      images.map((img) => (typeof img.decode === 'function' ? img.decode() : Promise.resolve())),
    ),
    promiseTimeout(IMAGE_DECODE_TIMEOUT_MS),
  ]);
}

/** `v-shared-element="{ id: \`debt-${debt.id}\`, part: 'avatar' }"` */
export const vSharedElement: Directive<HTMLElement, SharedElementRef> = {
  mounted(el, { value }) {
    registry.set(el, { id: value.id, part: value.part });
    notifyWaiters();
  },
  // Будим и без смены значения: цель могла стать видимой при перерисовке (`v-show`).
  updated(el, { value }) {
    const prev = registry.get(el);
    if (!prev || prev.id !== value.id || prev.part !== value.part) {
      registry.set(el, { id: value.id, part: value.part });
    }
    notifyWaiters();
  },
  beforeUnmount(el) {
    registry.delete(el);
  },
};
