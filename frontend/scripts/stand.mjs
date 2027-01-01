#!/usr/bin/env node
/**
 * Локальный стенд для проверки экранов: Postgres, бэкенд, фронтенд и вход в демо-профиль
 * с операциями во «На подтверждение».
 *
 * Запуск из корня: bun run stand
 * Вход: открыть <фронт>/__stand?to=/import-inbox — каждый заход создаёт свежий демо-профиль.
 * База общая для всех копий репозитория, поэтому миграции стенд не накатывает.
 * Порты: STAND_PORT (5174) и STAND_API_PORT (3001) — для второго стенда рядом.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(FRONTEND, '..');
const BACKEND = join(ROOT, 'backend');
const POSTGRES = 'finance-postgres';

const port = Number(process.env.STAND_PORT ?? 5174);
const apiPort = Number(process.env.STAND_API_PORT ?? 3001);
const appUrl = `http://localhost:${port}`;
const apiUrl = `http://localhost:${apiPort}`;

/** Две готовые к записи и по операции на каждый вопрос «Разбора». */
const INBOX = [
  { type: 'expense', amount: 45_000, merchant: 'KORZINKA', card: '*1951', category: 'Продукты' },
  { type: 'expense', amount: 27_000, merchant: 'YANDEX GO', card: '*1951', category: 'Транспорт' },
  {
    type: 'expense',
    amount: 250_000,
    merchant: 'CHAYHANA NAVRUZ',
    card: '*1951',
    category: 'Кафе',
  },
  { type: 'expense', amount: 350_000, merchant: 'ZOOMRAD P2P UZ2HU', card: '*1951' },
  {
    type: 'expense',
    amount: 32_000,
    merchant: 'OOO DLINNOE NAZVANIE MAGAZINA TASHKENT',
    card: '*1951',
  },
  { type: 'expense', amount: null, merchant: 'BEZ SUMMY', card: '*1951' },
  {
    type: 'expense',
    amount: 60_600,
    merchant: 'HAMKORBANK ATB OLMAZ',
    card: '*1951',
    text: '🏧 Снятие наличных',
  },
  { type: 'expense', amount: 18_000, merchant: 'MAGNIT', card: '*7777' },
  { type: 'income', amount: 1_500_000, merchant: 'POPOLNENIE', card: '*1951' },
];

function fail(message) {
  console.error(`stand: ${message}`);
  process.exit(1);
}

function isPortBusy(value) {
  return new Promise((done) => {
    const socket = createConnection({ port: value, host: 'localhost' })
      .once('connect', () => (socket.destroy(), done(true)))
      .once('error', () => done(false));
  });
}

async function waitFor(check, message) {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await new Promise((next) => setTimeout(next, 1000));
  }
  fail(message);
}

/** Основная копия репозитория: в worktree нет .env, а compose завёл бы там вторую базу. */
const gitDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT });
const MAIN_ROOT = join(resolve(ROOT, gitDir.toString().trim()), '..');

function backendEnvFile() {
  const found = [BACKEND, join(MAIN_ROOT, 'backend')]
    .map((dir) => join(dir, '.env'))
    .find(existsSync);
  return found ?? fail('нет backend/.env ни здесь, ни в основной копии');
}

const quote = (value) => (value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`);

/** Категорию бэкенд подсказывает с трёх подтверждённых импортов того же магазина. */
const pastImports = (userId) =>
  INBOX.filter(({ category }) => category).flatMap(({ type, amount, merchant, card, category }) =>
    [1, 2, 3].map(
      (month) => `
    WITH past AS (
      INSERT INTO transactions (user_id, account_id, category_id, amount, type, description, date)
      SELECT c.user_id, m.account_id, c.id, ${amount}, ${quote(type)}, ${quote(merchant)},
        now() - interval '${month} month'
      FROM categories c JOIN card_account_mappings m USING (user_id)
      WHERE c.user_id = ${quote(userId)} AND c.name = ${quote(category)} AND c.type = ${quote(type)}
      RETURNING id, date
    )
    INSERT INTO imported_transactions (user_id, raw_text, type, amount, merchant, card_mask,
      occurred_at, dedup_hash, status, transaction_id)
    SELECT ${[userId, `Стенд: ${merchant}`, type, amount, merchant, card].map(quote).join(', ')},
      date, ${quote(`stand-past-${month}-${merchant}`)}, 'confirmed', id FROM past;`,
    ),
  );

/** Банк видел трату, которой в приложении нет: одно уведомление сошлось, три следующих — нет. */
const divergence = (userId) => `
    INSERT INTO imported_transactions (user_id, raw_text, type, amount, merchant, card_mask,
      occurred_at, balance_after, dedup_hash, status)
    SELECT m.user_id, 'Стенд: сверка', 'expense', 10000, 'KORZINKA', m.card_mask,
      now() - step.minutes * interval '1 minute', b.balance - later.total + waiting.total - step.lost,
      'stand-divergence-' || step.minutes, 'confirmed'
    FROM card_account_mappings m
    JOIN account_balances b ON b.account_id = m.account_id AND b.currency = 'UZS'
    CROSS JOIN (VALUES (4, 0), (3, 300000), (2, 300000), (1, 300000)) AS step(minutes, lost)
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0) AS total
      FROM imported_transactions
      WHERE user_id = m.user_id AND card_mask = m.card_mask AND status = 'pending'
    ) waiting
    -- Демо-профиль датирует часть операций этой минутой: они позже уведомлений
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0) AS total
      FROM transactions WHERE account_id = m.account_id AND date > now() - interval '5 minutes' AND type <> 'adjustment'
    ) later
    WHERE m.user_id = ${quote(userId)};`;

function seedInbox(userId) {
  const rows = INBOX.map(({ type, amount, merchant, card, text = `Стенд: ${merchant}` }, i) => {
    const values = [userId, text, type, amount, 'UZS', merchant, card];
    return `(${values.map(quote).join(', ')}, now() - interval '${i} hours 10 minutes', ${quote(`stand-${i}`)})`;
  });
  const sql = `
    INSERT INTO card_account_mappings (user_id, card_mask, account_id)
    SELECT a.user_id, '*1951', a.id FROM accounts a
    JOIN account_balances b ON b.account_id = a.id AND b.currency = 'UZS'
    WHERE a.user_id = ${quote(userId)} AND a.type = 'basic' LIMIT 1;
    INSERT INTO imported_transactions
      (user_id, raw_text, type, amount, currency, merchant, card_mask, occurred_at, dedup_hash)
    VALUES ${rows.join(',\n')};
    ${pastImports(userId).join('')}
    ${divergence(userId)}`;
  // Имя базы и пользователь — из самого контейнера: пароль скрипту не нужен.
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      POSTGRES,
      'sh',
      '-c',
      'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ],
    { input: sql, stdio: ['pipe', 'ignore', 'pipe'] },
  );
}

/** Страница на адресе фронта: только оттуда можно положить вход в localStorage приложения. */
const LOGIN_PAGE = `<!doctype html><meta charset="utf-8"><title>Стенд</title><p>Вход…</p>
<script type="module">
  import { STORAGE_KEYS } from '/src/shared/config/storageKeys.ts';
  import { CURRENT_VERSION } from '/src/features/changelog/model/version.ts';
  const ok = (response) => response.ok ? response.json() : Promise.reject(new Error(response.status + ' ' + response.url));
  try {
    const { accessToken, user } = await fetch('${apiUrl}/api/auth/login/anonymous', {
      method: 'POST', credentials: 'include',
    }).then(ok);
    // Категории заводит фронт при первом открытии, а засеву они нужны раньше
    await fetch('${apiUrl}/api/categories/initialize-defaults', {
      method: 'POST', headers: { Authorization: 'Bearer ' + accessToken },
    }).then(ok);
    await fetch('/__stand/seed?user=' + user.id, { method: 'POST' }).then(ok);
    localStorage.clear();
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, accessToken);
    localStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETE, 'true');
    localStorage.setItem(STORAGE_KEYS.CHANGELOG_LAST_SEEN_VERSION, CURRENT_VERSION);
    const to = new URLSearchParams(location.search).get('to') ?? '/';
    location.replace(new URL(to, location.origin).pathname);
  } catch (error) {
    document.querySelector('p').textContent = 'Вход не удался: ' + error.message;
  }
</script>`;

const standPlugin = {
  name: 'stand-login',
  configureServer(server) {
    server.middlewares.use('/__stand', (req, res) => {
      const { pathname, searchParams } = new URL(req.url, appUrl);
      if (pathname !== '/seed') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(LOGIN_PAGE);
        return;
      }
      const userId = searchParams.get('user') ?? '';
      const isValid = req.method === 'POST' && /^[\da-f-]{36}$/i.test(userId);
      try {
        if (isValid) seedInbox(userId);
        res.statusCode = isValid ? 200 : 400;
      } catch (error) {
        console.error(String(error.stderr ?? error));
        res.statusCode = 500;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end('{}');
    });
  },
};

for (const value of [port, apiPort]) {
  if (await isPortBusy(value)) fail(`порт ${value} занят — задайте STAND_PORT и STAND_API_PORT`);
}

const envFile = backendEnvFile();
execFileSync('docker', ['compose', 'up', '-d', '--wait', 'postgres'], {
  cwd: MAIN_ROOT,
  stdio: 'inherit',
});
execFileSync('bun', ['run', 'build'], { cwd: BACKEND, stdio: 'inherit' });

const backend = spawn('node', [`--env-file=${envFile}`, 'dist/main.js'], {
  cwd: BACKEND,
  env: { ...process.env, PORT: String(apiPort), CORS_ORIGIN: appUrl },
  stdio: 'inherit',
});
backend.once('exit', (code) => fail(`бэкенд остановился, код ${code}`));
process.once('exit', () => backend.kill());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));
await waitFor(() => isPortBusy(apiPort), 'бэкенд не поднялся за минуту');

process.env.VITE_API_URL = apiUrl;
const server = await createServer({
  root: FRONTEND,
  plugins: [standPlugin],
  server: { port, strictPort: true },
});
await server.listen();
console.log(`\nСтенд готов: ${appUrl}/__stand?to=/import-inbox`);
