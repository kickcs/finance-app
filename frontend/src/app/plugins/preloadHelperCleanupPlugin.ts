import type { Plugin } from 'vite';

const PRELOAD_HELPER_ID = '\0vite/preload-helper.js';

const ORIGINAL_SNIPPET = [
  '\t\t\tif (isCss) return new Promise((res, rej) => {',
  '\t\t\t\tlink.addEventListener("load", res);',
  '\t\t\t\tlink.addEventListener("error", () => rej(/* @__PURE__ */ new Error(`Unable to preload CSS for ${dep}`)));',
  '\t\t\t});',
].join('\n');

const PATCHED_SNIPPET = [
  '\t\t\tif (isCss) return new Promise((res, rej) => {',
  '\t\t\t\tconst cleanup = () => {',
  '\t\t\t\t\tlink.removeEventListener("load", onLoad);',
  '\t\t\t\t\tlink.removeEventListener("error", onError);',
  '\t\t\t\t};',
  '\t\t\t\tconst onLoad = () => {',
  '\t\t\t\t\tcleanup();',
  '\t\t\t\t\tres();',
  '\t\t\t\t};',
  '\t\t\t\tconst onError = () => {',
  '\t\t\t\t\tcleanup();',
  '\t\t\t\t\trej(new Error(`Unable to preload CSS for ${dep}`));',
  '\t\t\t\t};',
  '\t\t\t\tlink.addEventListener("load", onLoad);',
  '\t\t\t\tlink.addEventListener("error", onError);',
  '\t\t\t});',
].join('\n');

/**
 * Vite вешает на `<link>` два обработчика и не снимает их после срабатывания:
 * `<link>` живёт в `<head>` вечно, а замыкание обработчика делит контекст с
 * `baseModule` — лоадером асинхронного компонента, созданным внутри setup.
 */
export function patchPreloadHelper(code: string): string {
  if (!code.includes(ORIGINAL_SNIPPET)) {
    throw new Error(
      'preload-helper-cleanup: не найден ожидаемый фрагмент Vite preload helper — обновите патч под новую версию Vite',
    );
  }
  return code.replace(ORIGINAL_SNIPPET, PATCHED_SNIPPET);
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
