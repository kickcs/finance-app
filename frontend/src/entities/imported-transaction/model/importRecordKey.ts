import { effectScope } from 'vue';
import { StorageSerializers, useLocalStorage } from '@vueuse/core';
import type { RecordAttempt, RecordKey } from '@/shared/api/recordOnce';

const keys = new Map<string, RecordKey>();

/**
 * Один ключ на операцию импорта, чем бы её ни записывали: инбоксом, сканом чека, формой крипты.
 * Переживает перезагрузку и саму запись — до ответа на подтверждение или отклонение импорта.
 */
export function importRecordKey(importId: string): RecordKey {
  const known = keys.get(importId);
  if (known) return known;
  // Своя область: закрытие экрана, который первым взял ключ, не должно остановить его сохранение.
  const attempt = effectScope(true).run(() =>
    useLocalStorage<RecordAttempt | null>(`import-record-key:${importId}`, null, {
      flush: 'sync',
      serializer: StorageSerializers.object,
    }),
  )!;
  const key: RecordKey = Object.assign(attempt, { isKeptAfterRecord: true });
  keys.set(importId, key);
  return key;
}
