import { ref, type Ref } from 'vue';
import { uuid } from '@/shared/lib/uuid';
import { wasRejected } from './http';

/** Незаконченная запись: дошла ли она, ещё не известно. */
export interface RecordAttempt {
  id: string;
  /** Первая попытка: запись «сейчас», повторённая после полуночи, — та же запись. */
  startedAt: string;
  /** Отправленное за все попытки из того, чего не будет в ответе сервера. */
  unseen: string[];
}

/**
 * `null` — незаконченной записи нет. Живёт столько же, сколько форма или черновик: повтор с тем же
 * id сервер узнаёт и второй раз не пишет.
 */
export type RecordKey = Ref<RecordAttempt | null> & {
  /** Забывает ключ не запись, а то, что идёт за ней: у импорта — его подтверждение. */
  isKeptAfterRecord?: boolean;
};

/** Ключ на каждый предмет записи: экран один, а людей и валют на нём несколько. */
export function createRecordKeys(): (subject: string) => RecordKey {
  const keys = new Map<string, RecordKey>();
  return (subject) => {
    const key = keys.get(subject) ?? ref(null);
    keys.set(subject, key);
    return key;
  };
}

/** `isRepeat` — прошлая попытка могла дойти, и в ответе бывает записанное ею, а не этим запросом. */
export async function recordOnce<T>(
  key: RecordKey,
  send: (id: string) => Promise<T>,
  unseen?: string,
): Promise<{ recorded: T; isRepeat: boolean; attempt: RecordAttempt }> {
  const earlier = key.value;
  const sent = new Set(earlier?.unseen);
  if (unseen !== undefined) sent.add(unseen);
  const attempt = {
    id: earlier?.id ?? uuid(),
    startedAt: earlier?.startedAt ?? new Date().toISOString(),
    unseen: [...sent],
  };
  key.value = attempt;
  try {
    const recorded = await send(attempt.id);
    if (!key.isKeptAfterRecord) key.value = null;
    return { recorded, isRepeat: earlier !== null, attempt };
  } catch (e) {
    // Отказ повтору не говорит, записалась ли первая попытка.
    if (!earlier && wasRejected(e)) key.value = null;
    throw e;
  }
}
