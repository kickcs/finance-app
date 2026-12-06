import type { Plugin } from 'vite';

/**
 * Сводит любой голый импорт `vue` к runtime-сборке.
 *
 * UMD-пакеты (vuedraggable) делают `require('vue')`, который резолвится в
 * CommonJS-вход `vue/index.js` вместе с компилятором шаблонов. `manualChunks`
 * кладёт всё из `node_modules/vue/` в стартовый `vue-core`, и компилятор,
 * нужный одной ленивой странице, ехал в каждый первый кадр. Только для сборки:
 * тесты монтируют компоненты со строковым `template` и без компилятора не живут.
 */
export function vueRuntimeOnlyPlugin(): Plugin {
  return {
    name: 'vue-runtime-only',
    apply: 'build',
    enforce: 'pre',
    resolveId(id, importer, options) {
      if (id !== 'vue') return null;
      return this.resolve('vue/dist/vue.runtime.esm-bundler.js', importer, {
        ...options,
        skipSelf: true,
      });
    },
  };
}
