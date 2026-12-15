import type { Plugin } from 'vite';

const PRELOAD_HELPER_ID = '\0vite/preload-helper.js';

// Под Bun (Docker-сборка) `preload.toString()` перепечатан: другие отступы, нет `new` и `@__PURE__`.
const CSS_LISTENERS =
  /link\.addEventListener\("load", res\);\s*link\.addEventListener\("error", \(\) => rej\((?:\/\* @__PURE__ \*\/ )?(?:new )?Error\(`Unable to preload CSS for \$\{dep\}`\)\)\);/;

const PATCHED_LISTENERS = [
  'const cleanup = () => { link.removeEventListener("load", onLoad); link.removeEventListener("error", onError); };',
  'const onLoad = () => { cleanup(); res(); };',
  'const onError = () => { cleanup(); rej(new Error(`Unable to preload CSS for ${dep}`)); };',
  'link.addEventListener("load", onLoad);',
  'link.addEventListener("error", onError);',
].join(' ');

/** Снимает слушатели `<link>` после срабатывания, чтобы они не держали замыкание загрузчика компонента. */
export function patchPreloadHelper(code: string): string {
  if (!CSS_LISTENERS.test(code)) {
    throw new Error(
      'preload-helper-cleanup: не найден ожидаемый фрагмент Vite preload helper — обновите патч под новую версию Vite',
    );
  }
  return code.replace(CSS_LISTENERS, () => PATCHED_LISTENERS);
}

export function preloadHelperCleanupPlugin(): Plugin {
  return {
    name: 'preload-helper-cleanup',
    enforce: 'post',
    apply: 'build',
    transform(code, id) {
      if (id !== PRELOAD_HELPER_ID) return null;
      return { code: patchPreloadHelper(code), map: null };
    },
  };
}
