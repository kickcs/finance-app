// Комментарий в добавленных строках — не длиннее двух строк. Старые длинные не мешают коммиту,
// пока их не трогают. Запускает lint-staged, файлы приходят аргументами.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const MAX_LINES = 2;
const BLOCKS = [
  { open: /^(\{\s*)?\/\*/, close: /\*\// },
  { open: /^<!--/, close: /-->/ },
];

/** Номера добавленных строк файла в индексе git. */
function addedLines(file) {
  const diff = execFileSync('git', ['diff', '--cached', '-U0', '--no-color', '--', file], {
    encoding: 'utf8',
  });
  const added = new Set();
  for (const [, start, count = '1'] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let i = 0; i < Number(count); i++) added.add(Number(start) + i);
  }
  return added;
}

/** Строка без знаков комментария; теги JSDoc за текст не считаются. */
function textOf(line) {
  const text = line.replace(/^\s*(\{\s*)?(\/\*+|\/\/+|<!--|\*(?!\/))?|(\*+\/\}?|-->)\s*$/g, '').trim();
  return text.startsWith('@') ? '' : text;
}

function commentsOf(source) {
  const lines = source.split('\n');
  const comments = [];
  for (let i = 0; i < lines.length; i++) {
    const from = i;
    const line = lines[i].trim();
    const block = BLOCKS.find(({ open }) => open.test(line));
    if (block) {
      while (i < lines.length - 1 && !block.close.test(lines[i])) i++;
    } else if (line.startsWith('//')) {
      while (lines[i + 1]?.trim().startsWith('//')) i++;
    } else {
      continue;
    }
    const length = lines.slice(from, i + 1).filter(textOf).length;
    comments.push({ from: from + 1, to: i + 1, length });
  }
  return comments;
}

const tooLong = process.argv.slice(2).flatMap((file) => {
  const added = addedLines(file);
  return commentsOf(readFileSync(file, 'utf8'))
    .filter(({ length }) => length > MAX_LINES)
    .filter(({ from, to }) => [...added].some((line) => line >= from && line <= to))
    .map(({ from, length }) => `${file}:${from} — комментарий в ${length} строк(и)`);
});

if (tooLong.length > 0) {
  console.error(tooLong.join('\n'));
  console.error(
    `Оставьте не больше ${MAX_LINES} строк: почему сделано так. Остальному место в описании коммита.`,
  );
  process.exit(1);
}
