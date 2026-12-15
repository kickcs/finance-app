import type { HtmlTagDescriptor, Plugin } from 'vite';
import type { OutputAsset, OutputChunk } from 'rolldown';
import {
  PREFETCH_MAP_ELEMENT_ID,
  PREFETCH_MODULE_PATHS,
  packPrefetchMap,
  type PrefetchMap,
} from '../router/prefetchModules';

type Bundle = Record<string, OutputChunk | OutputAsset>;

interface ChunkCssFields {
  viteMetadata?: { importedCss?: Iterable<string> };
  importedCss?: Iterable<string>;
}

function importedCss(chunk: OutputChunk): Iterable<string> {
  const fields = chunk as unknown as ChunkCssFields;
  return fields.viteMetadata?.importedCss ?? fields.importedCss ?? [];
}

function normalizePath(path: string): string {
  return path.split('\\').join('/');
}

/**
 * Строит карту «модуль цели → его чанки и стили по статическим импортам».
 * Ненайденная цель роняет сборку: иначе переименованная страница молча
 * выключила бы её префетч.
 */
export function buildPrefetchMap(
  bundle: Bundle,
  modulePaths: Record<string, string> = PREFETCH_MODULE_PATHS,
): PrefetchMap {
  const chunksByFacade = new Map<string, OutputChunk>();
  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk' && item.facadeModuleId) {
      chunksByFacade.set(normalizePath(item.facadeModuleId), item);
    }
  }

  const map: PrefetchMap = {};
  for (const [name, modulePath] of Object.entries(modulePaths)) {
    const normalized = normalizePath(modulePath);
    const suffix = `/${normalized.replace(/^\/+/, '')}`;
    let root: OutputChunk | undefined;
    for (const [facadeId, chunk] of chunksByFacade) {
      if (facadeId === normalized || facadeId.endsWith(suffix)) {
        root = chunk;
        break;
      }
    }
    if (!root) {
      throw new Error(`prefetch-map: не найден чанк цели «${name}» (${modulePath})`);
    }

    const scripts: string[] = [];
    const styles: string[] = [];
    const visited = new Set<string>();

    const visit = (chunk: OutputChunk) => {
      if (visited.has(chunk.fileName)) return;
      visited.add(chunk.fileName);
      scripts.push(chunk.fileName);
      for (const css of importedCss(chunk)) {
        if (!styles.includes(css)) styles.push(css);
      }
      for (const importedFile of chunk.imports ?? []) {
        const imported = bundle[importedFile];
        if (imported?.type === 'chunk') visit(imported);
      }
    };

    visit(root);
    map[modulePath] = { scripts, styles };
  }

  return map;
}

/** Вкладывает маленькую карту чанков в index.html: он precached с ревизией. */
export function prefetchMapPlugin(): Plugin {
  return {
    name: 'prefetch-map',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) {
          throw new Error('prefetch-map: transformIndexHtml не получил bundle');
        }
        const map = buildPrefetchMap(ctx.bundle as Bundle);
        const json = JSON.stringify(packPrefetchMap(map)).replace(/</g, '\\u003c');
        const tag: HtmlTagDescriptor = {
          tag: 'script',
          attrs: { type: 'application/json', id: PREFETCH_MAP_ELEMENT_ID },
          children: json,
          injectTo: 'head',
        };
        return { html, tags: [tag] };
      },
    },
  };
}
