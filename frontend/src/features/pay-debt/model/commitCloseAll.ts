import {
  applyDebtUpdate,
  debtQueryKeys,
  debtsApi,
  recordUnlessTaken,
  type CloseAllInput,
  type CloseAllResult,
  type RecordedEntry,
} from '@/entities/debt';
import { queryClient } from '@/shared/api/queryClient';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import type { RecordKey } from '@/shared/api/recordOnce';

/** `earlier` — прошлая попытка всё-таки записалась, и новой записи нет. */
type CloseAllOutcome =
  | { result: CloseAllResult; earlier: null }
  | { result: null; earlier: RecordedEntry };

/**
 * Один путь записи расчёта для всех экранов: кэш правится одним шагом по ответу, а не
 * до него — иначе экран под шторкой мигал пустым списком.
 */
export async function commitCloseAll(
  userId: string,
  input: CloseAllInput,
  key: RecordKey,
): Promise<CloseAllOutcome> {
  // Летящий ответ списка, посланный до расчёта, не должен лечь поверх новых остатков.
  await queryClient.cancelQueries({ queryKey: debtQueryKeys.all });
  try {
    const { entry, earlier } = await recordUnlessTaken(key, (id) => debtsApi.closeAll(id, input));
    const outcome = earlier ? { result: null, earlier } : { result: entry, earlier };
    for (const debt of (earlier ?? entry).debts) applyDebtUpdate(queryClient, debt.id, debt);
    // Перезапрос не ждём: кэш уже в конечном состоянии.
    invalidateDebtRelated(queryClient, userId).catch(() => {});
    return outcome;
  } catch (e) {
    // Ответ мог оборваться уже после записи — состояние спрашиваем у сервера.
    await invalidateDebtRelated(queryClient, userId).catch(() => {});
    throw e;
  }
}
