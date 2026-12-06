import { readFileSync } from 'node:fs';

const cache = new Map<string, boolean>();

/** Barrel = файл из одних реэкспортов и типов, без собственного кода. */
function isPureBarrel(id: string): boolean {
  const cached = cache.get(id);
  if (cached !== undefined) return cached;

  let source: string;
  try {
    source = readFileSync(id, 'utf8');
  } catch {
    cache.set(id, false);
    return false;
  }

  const statements = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);

  const pure = statements.every(
    (statement) =>
      /^export\s+(type\s+)?(\*|\{[\s\S]*\})\s+from\s+['"][^'"]+['"]$/.test(statement) ||
      /^export\s+\*\s+as\s+\w+\s+from\s+['"][^'"]+['"]$/.test(statement) ||
      /^(export|import)\s+type\s/.test(statement),
  );
  cache.set(id, pure);
  return pure;
}

/**
 * Чистые barrel'ы приложения помечаем свободными от побочных эффектов, чтобы
 * `experimental.lazyBarrel` вёл импорт прямо в нужный модуль. Иначе импорт
 * одного хука из `@/entities/debt` тащил в чанк Главной все компоненты слайса.
 */
export function appModuleSideEffects(id: string): boolean | undefined {
  if (!id.includes('/src/') || id.includes('/node_modules/')) return undefined;
  if (/\/index\.ts$/.test(id) && isPureBarrel(id)) return false;
  return undefined;
}
