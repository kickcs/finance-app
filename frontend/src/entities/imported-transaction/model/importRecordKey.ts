import { StorageSerializers, useLocalStorage } from '@vueuse/core';
import type { RecordAttempt, RecordKey } from '@/shared/api/recordOnce';

/**
 * Один ключ на операцию импорта: её записывают и из инбокса, и сканом чека. Хранится вне страницы —
 * после перезагрузки повтор тоже узнаёт запись, ответ на которую потерялся.
 */
export function importRecordKey(importId: string): RecordKey {
  return useLocalStorage<RecordAttempt | null>(`import-record-key:${importId}`, null, {
    flush: 'sync',
    serializer: StorageSerializers.object,
  });
}
