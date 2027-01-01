import type { Ref } from 'vue';
import { uuid } from '@/shared/lib/uuid';
import { wasRejected } from './http';

/**
 * Id записи, об исходе которой ещё не известно; `null` — незаконченной записи нет. Живёт столько же,
 * сколько форма или черновик: повтор с ним сервер узнаёт и второй раз не пишет.
 */
export type RecordKey = Ref<string | null>;

/** `isRepeat` — прошлая попытка могла дойти, и в ответе бывает записанное ею, а не этим запросом. */
export async function recordOnce<T>(
  key: RecordKey,
  send: (id: string) => Promise<T>,
): Promise<{ recorded: T; isRepeat: boolean }> {
  const isRepeat = key.value !== null;
  const id = (key.value ??= uuid());
  try {
    const recorded = await send(id);
    key.value = null;
    return { recorded, isRepeat };
  } catch (e) {
    // Отказ повтору не говорит, записалась ли первая попытка.
    if (!isRepeat && wasRejected(e)) key.value = null;
    throw e;
  }
}
