import type { EntityManager } from 'typeorm';

/**
 * Запирает id, которые придумал клиент: один ключ называет и операцию, и Долг, а таблицы у них
 * разные, и проверку «уже записано» не защитит ни одна из них. Берётся до долгов, операций и счетов.
 */
export async function lockRecordKeys(
  manager: EntityManager,
  keys: readonly (string | null | undefined)[],
): Promise<void> {
  const ordered = [...new Set(keys)].filter((key) => !!key).sort();
  for (const key of ordered) {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`record-key:${key}`]);
  }
}
