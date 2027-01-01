import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

type Db = Pick<EntityManager, 'query'>;

/** Запирает счета по id. NO KEY: вставка операций и долгов со ссылкой на счёт замка не ждёт. */
export async function lockAccounts(db: Db, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    'SELECT id FROM accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE',
    [ids],
  );
}

/** Чей счёт; `null` — счёта нет. */
export async function findAccountOwner(db: Db, accountId: string): Promise<string | null> {
  const rows = await db.query<{ user_id: string }[]>('SELECT user_id FROM accounts WHERE id = $1', [
    accountId,
  ]);
  return rows.length > 0 ? rows[0].user_id : null;
}

export function assertAccountOwner(owner: string | null, userId: string): void {
  if (owner === null) throw new NotFoundException('Account not found');
  if (owner !== userId) throw new ForbiddenException('Access denied');
}
