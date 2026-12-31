import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Размеры шрифта из `@theme` (`--text-*`): иначе tailwind-merge считает `text-body-sm` цветом
// и выбрасывает его рядом с `text-text-*`.
// В Tailwind v4 `leading-*` перебивает line-height размера при любом порядке, а tailwind-merge
// выбрасывал `leading-*`, стоящий перед размером.
const twMerge = extendTailwindMerge({
  override: {
    conflictingClassGroups: { 'font-size': [] },
  },
  extend: {
    theme: {
      text: [
        'display-lg',
        'display',
        'h1',
        'h2',
        'h3',
        'body-lg',
        'body',
        'body-sm',
        'caption',
        'caption-sm',
        'caption-xs',
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Без https (dev по локальной сети) `randomUUID` нет — тогда id выдаст сервер. */
export function createClientId(): string | undefined {
  return crypto.randomUUID?.();
}

export function isNonEmpty(val: unknown): boolean {
  return val !== null && val !== undefined && val !== '';
}

/** Strip undefined/null/empty values from an object for stable serialization */
export function cleanUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => isNonEmpty(v))) as Partial<T>;
}
