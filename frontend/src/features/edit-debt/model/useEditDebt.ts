import { computed, ref, type MaybeRefOrGetter, toValue } from 'vue';
import {
  useDebtMutations,
  useDebtFormModel,
  debtsApi,
  getDebtSplit,
  type Debt,
  type DebtFormFields,
  type DebtUpdate,
} from '@/entities/debt';
import { operationDay, operationMoment } from '@/shared/lib/date';
import { getServerErrorMessage } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import { useHaptics } from '@/shared/lib/haptics';

/** Долг в поля формы. Обратный ход — в `submit`. */
function toFormFields(d: Debt | null): Partial<DebtFormFields> | null {
  if (!d) return null;
  return {
    debt_type: d.debt_type,
    person_name: d.person_name ?? '',
    amount: d.total_amount,
    currency: d.currency,
    account_id: d.account_id,
    date: operationDay(d.created_at),
    due_date: d.next_payment_date,
    description: d.description ?? '',
    is_private: d.is_private,
    fee: d.fee_amount,
    // Долг без операции создания деньгами не двигал — комиссии у него нет.
    skip_transaction: !d.transaction_id,
  };
}

export function useEditDebt(
  debt: MaybeRefOrGetter<Debt | null>,
  userId: MaybeRefOrGetter<string | null>,
) {
  const { updateDebt } = useDebtMutations(userId);
  const { toast } = useToast();
  const { trigger } = useHaptics();

  const { fields, isValid, isDirty, changed, updateField, reset } = useDebtFormModel({
    initial: () => toFormFields(toValue(debt)),
    // Счёт нельзя обнулить у долга, за которым стоит операция: ей некуда лечь.
    requiresAccount: () => !!toValue(debt)?.transaction_id,
  });

  const isSubmitting = ref(false);

  /**
   * Направление задаёт категории платежей возврата. Перевернуть долг, по
   * которому уже возвращали, значит развернуть их в обратную сторону.
   */
  const canChangeDirection = computed(() => {
    const d = toValue(debt);
    return !!d && getDebtSplit(d).paid === 0;
  });

  /**
   * Комиссию правит расходная запись за ней. У долгов, заведённых до этой
   * связи, её нет — там комиссия остаётся такой, какой была.
   */
  const canChangeFee = computed(() => {
    const d = toValue(debt);
    return !!d && !!d.transaction_id && (d.fee_amount === 0 || !!d.fee_transaction_id);
  });

  const warnings = computed(() => {
    const result: string[] = [];
    const d = toValue(debt);
    if (!d?.transaction_id) return result;
    const c = changed.value;
    if (c.amount !== undefined) result.push('Сумма связанной транзакции тоже будет обновлена');
    if (c.date !== undefined) result.push('Дата связанной транзакции тоже будет обновлена');
    if (c.account_id !== undefined) {
      result.push('Операция переедет на выбранный счёт, балансы обоих пересчитаются');
    }
    if (c.debt_type !== undefined) {
      result.push('Операция сменит направление: расход станет доходом или наоборот');
    }
    return result;
  });

  async function submit(): Promise<boolean> {
    const d = toValue(debt);
    if (!d || !isValid.value || !isDirty.value) return false;

    isSubmitting.value = true;
    try {
      const f = fields.value;
      const c = changed.value;
      const updates: DebtUpdate = {};

      if (c.person_name !== undefined) updates.person_name = f.person_name;
      if (c.debt_type !== undefined && canChangeDirection.value) updates.debt_type = f.debt_type;
      // Остаток за суммой двигает сервер: правило «возвращённое остаётся
      // возвращённым» одно на всех, и клиенту его знать незачем.
      if (c.amount !== undefined) updates.total_amount = f.amount;
      if (c.description !== undefined) updates.description = f.description || null;
      if (c.is_private !== undefined) updates.is_private = f.is_private;
      if (c.date !== undefined && f.date) {
        updates.created_at = operationMoment(f.date, d.created_at);
      }
      if (c.due_date !== undefined) updates.next_payment_date = f.due_date;
      if (c.account_id !== undefined) updates.account_id = f.account_id;
      if (c.fee !== undefined && canChangeFee.value) updates.fee_amount = f.fee;

      // Долю участника меняет правка расхода: только она не даст долям его превысить.
      if (d.source_transaction_id && c.amount !== undefined && getDebtSplit(d).paid === 0) {
        await debtsApi.editSplit(d.source_transaction_id, {
          update: [{ debt_id: d.id, amount: f.amount }],
        });
      }
      await updateDebt(d.id, updates);

      trigger('success');
      toast({ title: 'Долг обновлён' });
      return true;
    } catch (e) {
      toast({
        title: 'Не удалось обновить долг',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      return false;
    } finally {
      isSubmitting.value = false;
    }
  }

  return {
    formData: fields,
    isValid,
    isDirty,
    canChangeDirection,
    canChangeFee,
    isSubmitting,
    warnings,
    updateField,
    submit,
    reset,
  };
}
