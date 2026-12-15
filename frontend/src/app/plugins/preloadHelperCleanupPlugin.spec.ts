import { describe, expect, it } from 'vitest';
import { patchPreloadHelper } from './preloadHelperCleanupPlugin';

const FIXTURE = [
  'function preload(baseModule, deps) {',
  '\t\tpromise = allSettled(deps.map((dep) => {',
  '\t\t\tdocument.head.appendChild(link);',
  '\t\t\tif (isCss) return new Promise((res, rej) => {',
  '\t\t\t\tlink.addEventListener("load", res);',
  '\t\t\t\tlink.addEventListener("error", () => rej(/* @__PURE__ */ new Error(`Unable to preload CSS for ${dep}`)));',
  '\t\t\t});',
  '\t\t}));',
  '}',
].join('\n');

// Так `preload.toString()` выглядит под Bun: исходник перепечатан.
const BUN_FIXTURE = [
  'function preload(baseModule, deps) {',
  '      if (isCss)',
  '        return new Promise((res, rej) => {',
  '          link.addEventListener("load", res);',
  '          link.addEventListener("error", () => rej(Error(`Unable to preload CSS for ${dep}`)));',
  '        });',
  '}',
].join('\n');

describe('patchPreloadHelper', () => {
  it('снимает оба обработчика после первого срабатывания', () => {
    const patched = patchPreloadHelper(FIXTURE);

    expect(patched).not.toContain('link.addEventListener("load", res)');
    expect(patched).toContain('link.removeEventListener("load", onLoad)');
    expect(patched).toContain('link.removeEventListener("error", onError)');
    expect(patched).toContain('link.addEventListener("load", onLoad)');
    expect(patched).toContain('link.addEventListener("error", onError)');
    expect(patched).toContain('res()');
    expect(patched).toContain('rej(new Error(`Unable to preload CSS for ${dep}`))');
  });

  it('патчит helper, перепечатанный Bun', () => {
    const patched = patchPreloadHelper(BUN_FIXTURE);

    expect(patched).not.toContain('link.addEventListener("load", res)');
    expect(patched).toContain('link.removeEventListener("error", onError)');
    expect(patched).toContain('rej(new Error(`Unable to preload CSS for ${dep}`))');
  });

  it('падает, если ожидаемый фрагмент не найден', () => {
    expect(() => patchPreloadHelper('export const __vitePreload = () => {};')).toThrow(
      /не найден ожидаемый фрагмент/,
    );
  });
});
