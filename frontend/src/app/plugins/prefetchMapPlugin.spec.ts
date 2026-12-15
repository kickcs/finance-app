import { describe, it, expect } from 'vitest';
import type { OutputAsset, OutputChunk } from 'rolldown';
import { buildPrefetchMap, prefetchMapPlugin } from './prefetchMapPlugin';
import {
  PREFETCH_MAP_ELEMENT_ID,
  PREFETCH_MODULE_PATHS,
  packPrefetchMap,
  unpackPrefetchMap,
  type PackedPrefetchMap,
} from '../router/prefetchModules';

type Bundle = Record<string, OutputChunk | OutputAsset>;

function chunk(
  fileName: string,
  facadeModuleId: string | null,
  imports: string[] = [],
  css: string[] = [],
): OutputChunk {
  return {
    type: 'chunk',
    fileName,
    facadeModuleId,
    imports,
    viteMetadata: { importedCss: new Set(css) },
  } as unknown as OutputChunk;
}

const historyModule = 'src/pages/history/HistoryPage.vue';

const fixture: Bundle = {
  'pages/HistoryPage-1.js': chunk(
    'pages/HistoryPage-1.js',
    '/repo/frontend/src/pages/history/HistoryPage.vue',
    ['chunks/shared-1.js', 'chunks/missing.js'],
    ['css/HistoryPage-1.css'],
  ),
  'chunks/shared-1.js': chunk(
    'chunks/shared-1.js',
    null,
    ['chunks/deep-1.js', 'pages/HistoryPage-1.js'],
    ['css/shared-1.css'],
  ),
  'chunks/deep-1.js': chunk('chunks/deep-1.js', null, [], ['css/HistoryPage-1.css']),
  'assets/logo.svg': { type: 'asset', fileName: 'assets/logo.svg' } as OutputAsset,
};

describe('карта префетча из бандла', () => {
  it('собирает чанк цели, транзитивные зависимости и их стили', () => {
    expect(buildPrefetchMap(fixture, { history: historyModule })).toEqual({
      [historyModule]: {
        scripts: ['pages/HistoryPage-1.js', 'chunks/shared-1.js', 'chunks/deep-1.js'],
        styles: ['css/HistoryPage-1.css', 'css/shared-1.css'],
      },
    });
  });

  it('не дублирует файлы при циклических импортах', () => {
    const result = buildPrefetchMap(fixture, { history: historyModule })[historyModule];
    expect(result.scripts).toHaveLength(3);
    expect(result.styles).toHaveLength(2);
  });

  it('понимает запасное поле importedCss, если viteMetadata нет', () => {
    const legacyChunk = {
      ...chunk('pages/Legacy-1.js', '/repo/src/pages/legacy/Legacy.vue'),
      viteMetadata: undefined,
      importedCss: ['css/legacy.css'],
    } as unknown as OutputChunk;
    const result = buildPrefetchMap(
      { 'pages/Legacy-1.js': legacyChunk },
      { legacy: 'src/pages/legacy/Legacy.vue' },
    );
    expect(result['src/pages/legacy/Legacy.vue'].styles).toEqual(['css/legacy.css']);
  });

  it('роняет сборку, если модуль цели не найден в бандле', () => {
    expect(() =>
      buildPrefetchMap(fixture, { missing: 'src/pages/missing/MissingPage.vue' }),
    ).toThrow(/missing\/MissingPage/);
  });

  it('плагин вкладывает карту в index.html и экранирует закрывающий тег', () => {
    const plugin = prefetchMapPlugin();
    const hook = plugin.transformIndexHtml;
    if (!hook || typeof hook !== 'object' || !('handler' in hook)) {
      throw new Error('у плагина нет transformIndexHtml-хука');
    }

    const bundle: Bundle = {};
    for (const [index, modulePath] of Object.values(PREFETCH_MODULE_PATHS).entries()) {
      const fileName = index === 0 ? 'pages/T0<x.js' : `pages/T${index}.js`;
      bundle[fileName] = chunk(fileName, `/repo/frontend/${modulePath}`);
    }
    const result = hook.handler.call({} as never, '<html><head></head></html>', {
      bundle: bundle as never,
      path: '/index.html',
      filename: '/repo/frontend/index.html',
      server: undefined,
    }) as {
      html: string;
      tags?: Array<{ attrs?: { id?: string; type?: string }; children?: string }>;
    };
    const tag = result.tags?.[0];
    expect(tag?.attrs?.id).toBe(PREFETCH_MAP_ELEMENT_ID);
    expect(tag?.attrs?.type).toBe('application/json');
    expect(String(tag?.children)).not.toContain('<');
    expect(String(tag?.children)).toContain('\\u003c');
    const packed = JSON.parse(String(tag?.children)) as PackedPrefetchMap;
    expect(unpackPrefetchMap(packed)).toHaveProperty('src/pages/history/HistoryPage.vue');
  });
});

describe('упаковка карты префетча', () => {
  it('перечисляет общий файл один раз и восстанавливает карту без потерь', () => {
    const map = {
      a: { scripts: ['pages/a.js', 'chunks/shared.js'], styles: ['css/shared.css'] },
      b: { scripts: ['pages/b.js', 'chunks/shared.js'], styles: ['css/shared.css'] },
    };
    const packed = packPrefetchMap(map);
    expect(packed.files.filter((f) => f === 'chunks/shared.js')).toHaveLength(1);
    expect(unpackPrefetchMap(packed)).toEqual(map);
  });
});
