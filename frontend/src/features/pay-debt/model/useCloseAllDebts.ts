import { ref } from 'vue';
import { alreadyRecordedToast, type RecordedEntry } from '@/entities/debt';
import { getServerErrorMessage } from '@/shared/api/http';
import type { RecordKey } from '@/shared/api/recordOnce';
import { useToast } from '@/shared/ui';
import type { Debt } from '@/shared/api/database.types';
import { buildCloseAllInput, type CloseAllInputOptions } from './closeAllInput';
import { commitCloseAll } from './commitCloseAll';

interface CloseAllOptions extends CloseAllInputOptions {
  /** Не показывать тост «Все долги закрыты» при успехе (остальные тосты остаются). */
  skipSuccessToast?: boolean;
  /** Заголовок тоста ошибки (по умолчанию «Не удалось закрыть все долги»). */
  errorToastTitle?: string;
}

interface RecordedPayment {
  /** Первый из платежей — им подтверждают импорт; `null`, если деньги не двигались. */
  transactionId: string | null;
  /** Вместо нового расчёта нашлась прежняя запись; пользователю о ней уже сказано. */
  earlier: RecordedEntry | null;
}

export function useCloseAllDebts() {
  const { toast } = useToast();
  const isClosing = ref(false);

  async function closeAllDebts(
    debts: Debt[],
    selectedAccountId: string,
    userId: string,
    key: RecordKey,
    options?: CloseAllOptions,
  ): Promise<RecordedPayment | null> {
    isClosing.value = true;

    try {
      const { result, earlier } = await commitCloseAll(
        userId,
        buildCloseAllInput(debts, selectedAccountId, options),
        key,
      );
      if (earlier) {
        toast(alreadyRecordedToast(earlier));
        return { transactionId: earlier.transaction?.id ?? null, earlier };
      }

      if (!options?.skipSuccessToast) {
        toast({ title: 'Все долги закрыты', variant: 'success' });
      }
      return { transactionId: result.payment_transaction_ids[0] ?? null, earlier: null };
    } catch (e) {
      console.error('Failed to close all debts:', e);
      toast({
        title: options?.errorToastTitle ?? 'Не удалось закрыть все долги',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      return null;
    } finally {
      isClosing.value = false;
    }
  }

  return {
    isClosing,
    closeAllDebts,
  };
}
