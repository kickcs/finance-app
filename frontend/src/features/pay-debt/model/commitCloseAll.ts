import {
  applyDebtUpdate,
  debtQueryKeys,
  debtsApi,
  type CloseAllInput,
  type CloseAllResult,
} from '@/entities/debt';
import { queryClient } from '@/shared/api/queryClient';
import { invalidateDebtRelated } from '@/shared/api/invalidation';

/**
 * Один путь записи расчёта для всех экранов: кэш правится одним шагом по ответу, а не
 * до него — иначе экран под шторкой мигал пустым списком.
 */
export async function commitCloseAll(
  userId: string,
  input: CloseAllInput,
): Promise<CloseAllResult> {
  // Летящий ответ списка, посланный до расчёта, не должен лечь поверх новых остатков.
  await queryClient.cancelQueries({ queryKey: debtQueryKeys.all });
  try {
    const result = await debtsApi.closeAll(input);
    for (const debt of result.debts) applyDebtUpdate(queryClient, debt.id, debt);
    // Перезапрос не ждём: кэш уже в конечном состоянии.
    invalidateDebtRelated(queryClient, userId).catch(() => {});
    return result;
  } catch (e) {
    // Ответ мог оборваться уже после записи — состояние спрашиваем у сервера.
    await invalidateDebtRelated(queryClient, userId).catch(() => {});
    throw e;
  }
}
