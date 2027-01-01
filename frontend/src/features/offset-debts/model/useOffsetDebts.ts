import { ref, type MaybeRefOrGetter } from 'vue';
import { alreadyRecordedToast, recordUnlessTaken, useDebtMutations } from '@/entities/debt';
import { createRecordKeys } from '@/shared/api/recordOnce';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useToast } from '@/shared/ui';

/**
 * Зачёт целиком считает и проводит сервер: он трогает два долга и две записи
 * разом, и на клиенте эта цепочка обрывалась бы на полпути. Здесь остаётся
 * только состояние кнопки и тост — новые остатки приезжают в ответе и их
 * применяет мутация.
 */
export function useOffsetDebts(userId: MaybeRefOrGetter<string | null>) {
  const { toast } = useToast();
  const { offsetDebts: runOffset } = useDebtMutations(userId);
  const isOffsetting = ref(false);
  const keyOf = createRecordKeys();

  async function offsetDebts(personName: string, currency: string): Promise<boolean> {
    isOffsetting.value = true;
    try {
      const { entry: result, earlier } = await recordUnlessTaken(
        keyOf(`${personName}:${currency}`),
        (id) => runOffset(id, personName, currency),
      );
      if (earlier) {
        toast(alreadyRecordedToast(earlier));
        return true;
      }
      toast({
        title: 'Долги зачтены',
        description: `Списано по ${formatCurrency(result.offset_amount, result.currency)} с каждой стороны`,
        variant: 'success',
      });
      return true;
    } catch (error) {
      console.error('Failed to offset debts:', error);
      toast({ title: 'Не удалось зачесть долги', variant: 'error' });
      return false;
    } finally {
      isOffsetting.value = false;
    }
  }

  return { isOffsetting, offsetDebts };
}
