import type { EntityManager } from 'typeorm';

/** Массовые операции одного пользователя идут по очереди: вторая выбирает строки уже после первой. */
export async function lockBulkOperations(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`bulk-edit:${userId}`]);
}
