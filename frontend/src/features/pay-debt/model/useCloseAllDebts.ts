import { ref } from 'vue';
import { getServerErrorMessage } from '@/shared/api/http';
import { useToast } from '@/shared/ui';
import type { Debt } from '@/shared/api/database.types';
import { buildCloseAllInput, type CloseAllInputOptions } from './closeAllInput';
import { commitCloseAll } from './commitCloseAll';

interface CloseAllOptions extends CloseAllInputOptions {
  /** Вызывается один раз с id первой созданной транзакции (нужен confirm'у импорта). */
  onTransactionCreated?: (transactionId: string) => void;
  /** Не показывать тост «Все долги закрыты» при успехе (ошибочный тост остаётся). */
  skipSuccessToast?: boolean;
  /** Заголовок тоста ошибки (по умолчанию «Не удалось закрыть все долги»). */
  errorToastTitle?: string;
}

export function useCloseAllDebts() {
  const { toast } = useToast();
  const isClosing = ref(false);

  async function closeAllDebts(
    debts: Debt[],
    selectedAccountId: string,
    userId: string,
    options?: CloseAllOptions,
  ): Promise<boolean> {
    if (debts.length === 0) return true;

    isClosing.value = true;

    try {
      const result = await commitCloseAll(
        userId,
        buildCloseAllInput(debts, selectedAccountId, options),
      );

      const firstPaymentId = result.payment_transaction_ids[0];
      if (firstPaymentId) options?.onTransactionCreated?.(firstPaymentId);

      if (!options?.skipSuccessToast) {
        toast({ title: 'Все долги закрыты', variant: 'success' });
      }
      return true;
    } catch (e) {
      console.error('Failed to close all debts:', e);
      toast({
        title: options?.errorToastTitle ?? 'Не удалось закрыть все долги',
        description: getServerErrorMessage(e),
        variant: 'error',
      });
      return false;
    } finally {
      isClosing.value = false;
    }
  }

  return {
    isClosing,
    closeAllDebts,
  };
}
