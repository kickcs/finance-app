import { ref } from 'vue';
import { useQueryClient } from '@tanstack/vue-query';
import { invalidateDebtRelated } from '@/shared/api/invalidation';
import { recordOnce, type RecordKey } from '@/shared/api/recordOnce';
import type { Debt } from '@/shared/api/database.types';
import { useToast } from '@/shared/lib/composables/useToast';
import { operationDay } from '@/shared/lib/date';
import { roundAmount } from '@/shared/lib/format/currency';
import { debtsApi, type IssueDebtInput, type IssuedDebt } from './debtsApi';

export interface DebtToIssue extends Omit<IssueDebtInput, 'id' | 'transaction_id' | 'fee_amount'> {
  /** Ушли ли деньги со счёта: без этого Долг живёт без операции и комиссии. */
  moves_money: boolean;
  /** Комиссия сверх суммы; бывает только при выдаче. */
  fee?: number;
}

export interface IssuedDebtResult extends IssuedDebt {
  /** Кэш догнал сервер. Ждать не обязательно: сам Долг уже записан. */
  synced: Promise<void>;
}

/** Что из записанного заметит пользователь, если дошла прошлая попытка, а форму успели поправить. */
function essence(debt: Omit<IssueDebtInput, 'id' | 'transaction_id'>): string {
  return JSON.stringify([
    debt.debt_type,
    debt.person_name.trim(),
    roundAmount(debt.amount, debt.currency),
    debt.currency,
    debt.account_id || null,
    operationDay(debt.date),
    debt.fee_amount ?? 0,
    debt.description || null,
  ]);
}

function essenceOfRecorded(debt: Debt): string {
  return essence({
    ...debt,
    person_name: debt.person_name ?? '',
    amount: debt.total_amount,
    date: debt.created_at,
  });
}

/** Единственный вход выдачи Долга — для формы, импорта и чужого чека. */
export function useIssueDebt() {
  const formKey: RecordKey = ref(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  /** `key` передают, когда черновик живёт дольше экрана. */
  async function issueDebt(
    userId: string,
    { moves_money, fee = 0, ...debt }: DebtToIssue,
    key = formKey,
  ): Promise<IssuedDebtResult> {
    const input = {
      ...debt,
      person_name: debt.person_name.trim(),
      fee_amount: moves_money && debt.debt_type === 'given' ? fee : 0,
    };
    const { recorded, isRepeat } = await recordOnce(key, (id) =>
      // Один id на долг и операцию: черновик, ставший раздельным расходом, повторится с ним же.
      debtsApi.issue({ ...input, id, transaction_id: moves_money ? id : null }),
    );
    if (isRepeat && essenceOfRecorded(recorded.debt) !== essence(input)) {
      toast({
        title: 'Долг уже записан',
        description: 'Прошлая попытка дошла с прежними данными — поправьте их в «Долгах»',
        variant: 'warning',
      });
    }
    return { ...recorded, synced: invalidateDebtRelated(queryClient, userId).catch(console.error) };
  }

  return { issueDebt };
}
