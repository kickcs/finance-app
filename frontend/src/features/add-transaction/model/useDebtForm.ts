import { ref, computed } from 'vue';
import { useMutation } from '@tanstack/vue-query';
import { useDebtFormModel, useIssueDebt, type DebtFormFields } from '@/entities/debt';
import { getServerErrorMessage } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import { operationMoment } from '@/shared/lib/date';
import { useFormRecordKey } from './formRecordKey';

export type DebtFormData = DebtFormFields;

/** С чем открыть панель долга: «Дать ещё» знает человека и направление. */
export type DebtPrefill = Partial<Pick<DebtFormData, 'person_name' | 'debt_type'>>;

/** Создание долга поверх общей модели формы: она держит поля, здесь — запрос. */
export function useDebtForm() {
  const { toast } = useToast();
  const { fields, isValid, updateField, reset } = useDebtFormModel();
  const { issueDebt } = useIssueDebt();
  const key = useFormRecordKey();
  const error = ref<string | null>(null);

  const mutation = useMutation({
    mutationFn: (userId: string) => {
      const f = fields.value;
      const debt = {
        debt_type: f.debt_type,
        person_name: f.person_name,
        amount: f.amount,
        currency: f.currency,
        account_id: f.account_id,
        date: operationMoment(f.date),
        moves_money: !f.skip_transaction,
        fee: f.fee,
        description: f.description || null,
        is_private: f.is_private,
        next_payment_date: f.due_date,
      };
      return issueDebt(userId, debt, key);
    },

    onSuccess: ({ synced, isAsWanted }) => {
      const { debt_type, person_name } = fields.value;
      if (isAsWanted) {
        toast({
          title: 'Долг создан',
          description:
            debt_type === 'given'
              ? `Вы дали в долг ${person_name}`
              : `Вы взяли в долг у ${person_name}`,
          variant: 'success',
        });
      }
      resetForm();
      // Возвращаем промис: mutateAsync дождётся кэша, и экран долгов откроется уже с новым долгом.
      return synced;
    },

    onError: (e) => {
      error.value = getServerErrorMessage(e) ?? 'Не удалось создать долг';
      toast({
        title: 'Не удалось создать долг',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
    },
  });

  const isSubmitting = computed(() => mutation.isPending.value);

  /** `true` — деньги записаны, форму можно закрывать. */
  async function createDebt(userId: string): Promise<boolean> {
    if (!isValid.value) {
      error.value = 'Заполните все обязательные поля';
      return false;
    }
    error.value = null;
    try {
      await mutation.mutateAsync(userId);
      return true;
    } catch {
      return false;
    }
  }

  function resetForm() {
    reset();
    error.value = null;
    mutation.reset();
  }

  return {
    formData: fields,
    isValid,
    isSubmitting,
    error,
    createDebt,
    updateField,
    resetForm,
  };
}
