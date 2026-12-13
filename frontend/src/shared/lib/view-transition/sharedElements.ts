import type { Directive } from 'vue';
import { promiseTimeout } from '@vueuse/core';

// Имя перехода получает только выбранная карточка и только на время перехода: с именами у всех
// карточек каждая снялась бы отдельным слоем и осталась на месте, пока страница уезжает.

/** `id` — сущность (`debt-<uuid>`), `part` — её часть (`avatar`, `amount`). Пара `id + part` должна совпасть на обеих страницах. */
export interface SharedElementRef {
  id: string;
  part: string;
}

interface Entry extends SharedElementRef {
  name: string;
  /** `shared` — общий класс для CSS, `shared-<part>` — для правил конкретной части (у карточки своя обрезка). */
  classes: string;
}

/** Клик и старт навигации разделяет загрузка чанка; дольше — значит, навигация уже не та. */
const ARM_TTL_MS = 1500;

/** Картинку, не успевшую декодироваться, снимок покажет пустой; дольше ждать нельзя — экран заморожен. */
const IMAGE_DECODE_TIMEOUT_MS = 100;

const toIdent = (raw: string) => raw.replace(/[^\w-]/g, '-');

const registry = new Map<HTMLElement, Entry>();
const named = new Set<HTMLElement>();
let armed: { id: string; at: number } | null = null;
let active: { id: string; parts: Set<string> } | null = null;
let notifyNamed: (() => void) | null = null;

const toEntry = ({ id, part }: SharedElementRef): Entry => ({
  id,
  part,
  name: toIdent(`vt-${id}-${part}`),
  classes: `shared shared-${toIdent(part)}`,
});

/** Одинаковое имя у двух элементов в одном снимке роняет весь переход — второму имя не даём. */
function isNameTaken(name: string, self: HTMLElement): boolean {
  for (const el of named) {
    if (el !== self && registry.get(el)?.name === name) return true;
  }
  return false;
}

function apply(el: HTMLElement, entry: Entry) {
  const on =
    active !== null &&
    active.id === entry.id &&
    active.parts.has(entry.part) &&
    !isNameTaken(entry.name, el);
  if (on) {
    el.style.setProperty('view-transition-name', entry.name);
    el.style.setProperty('view-transition-class', entry.classes);
    named.add(el);
    notifyNamed?.();
  } else {
    el.style.removeProperty('view-transition-name');
    el.style.removeProperty('view-transition-class');
    named.delete(el);
  }
}

/** Части сущности, видимые сейчас на экране: скрытый элемент в снимок не попадёт, и пары у него не будет. */
function visibleParts(id: string): Set<string> {
  const parts = new Set<string>();
  registry.forEach((entry, el) => {
    if (entry.id === id && el.getClientRects().length > 0) parts.add(entry.part);
  });
  return parts;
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

/**
 * Раздаёт имена частям сущности `id`, видимым на старой странице; `null` снимает все.
 * Часть без пары в старом снимке выросла бы из пустоты, а так проявится вместе со страницей.
 */
export function activateSharedElement(id: string | null): void {
  active = id === null ? null : { id, parts: visibleParts(id) };
  registry.forEach((entry, el) => apply(el, entry));
}

/** Есть ли сейчас в DOM элемент сущности `id` — без него переход с общим элементом не нужен. */
export function hasSharedElement(id: string): boolean {
  for (const entry of registry.values()) if (entry.id === id) return true;
  return false;
}

/** Ждёт пару на новой странице: список счетов рисует строки тиком позже (асинхронный draggable). */
export function waitForSharedTarget(timeoutMs: number): Promise<void> {
  if (named.size > 0) return Promise.resolve();
  return Promise.race([
    new Promise<void>((resolve) => (notifyNamed = resolve)),
    promiseTimeout(timeoutMs),
  ]).finally(() => (notifyNamed = null));
}

/** Ждёт декодирования картинок в названных элементах: иконки валют грузятся лениво. */
export async function decodeSharedImages(): Promise<void> {
  const images: HTMLImageElement[] = [];
  named.forEach((el) => {
    if (el instanceof HTMLImageElement) images.push(el);
    images.push(...el.querySelectorAll('img'));
  });
  if (images.length === 0) return;
  await Promise.race([
    Promise.allSettled(images.map((img) => img.decode())),
    promiseTimeout(IMAGE_DECODE_TIMEOUT_MS),
  ]);
}

/** `v-shared-element="{ id: \`debt-${debt.id}\`, part: 'avatar' }"` */
export const vSharedElement: Directive<HTMLElement, SharedElementRef> = {
  mounted(el, { value }) {
    const entry = toEntry(value);
    registry.set(el, entry);
    apply(el, entry);
  },
  updated(el, { value }) {
    const prev = registry.get(el);
    if (prev && prev.id === value.id && prev.part === value.part) return;
    const entry = toEntry(value);
    registry.set(el, entry);
    apply(el, entry);
  },
  beforeUnmount(el) {
    registry.delete(el);
    named.delete(el);
  },
};
