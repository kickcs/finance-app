import { ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useRouter } from 'vue-router';
import { useDivergences, type Divergence } from '@/entities/imported-transaction';
import { useOperationNotice } from '@/entities/transaction';
import { getServerErrorMessage } from '@/shared/api/http';
import { createRecordKeys, recordOnce } from '@/shared/api/recordOnce';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { formatCurrency } from '@/shared/lib/format/currency';
import { useToast } from '@/shared/ui';

/** Своя запись на каждое расхождение: следующее по той же карте — уже другое. */
const recordSubject = ({ card_mask, diverged_at, difference }: Divergence) =>
  [card_mask, diverged_at, difference].join(' ');

export function useReconcileCard(userId: MaybeRefOrGetter<string | null>) {
  const router = useRouter();
  const { toast } = useToast();
  const operationNotice = useOperationNotice();
  const { divergences, hideDivergence, showDivergence, alignBalance } = useDivergences(userId);
  const keyOf = createRecordKeys();
  const isBusy = ref(false);

  const toastFailed = (title: string, e: unknown) =>
    toast({
      title,
      description: getServerErrorMessage(e) ?? 'Проверьте интернет и попробуйте ещё раз',
      variant: 'error',
    });

  async function run(failedTitle: string, work: (uid: string) => Promise<void>) {
    const uid = toValue(userId);
    if (!uid || isBusy.value) return;
    isBusy.value = true;
    try {
      await work(uid);
    } catch (e) {
      toastFailed(failedTitle, e);
    } finally {
      isBusy.value = false;
    }
  }

  const align = (divergence: Divergence) =>
    run('Не удалось выровнять остаток', async (uid) => {
      const { recorded } = await recordOnce(keyOf(recordSubject(divergence)), (id) =>
        alignBalance(divergence, id),
      );
      const { difference, currency } = divergence;
      toast({
        title: 'Остаток выровнен',
        description: `Корректировка ${formatCurrency(difference, currency, { showSign: true })}`,
        variant: 'success',
        action: {
          label: 'Отменить',
          doneTitle: 'Отменили',
          onClick: () => operationNotice.undo(uid, recorded),
        },
      });
    });

  async function show(divergence: Divergence): Promise<boolean> {
    try {
      await showDivergence(divergence);
      return true;
    } catch (e) {
      toastFailed('Не удалось вернуть', e);
      return false;
    }
  }

  const hide = (divergence: Divergence) =>
    run('Не удалось скрыть', async () => {
      await hideDivergence(divergence);
      toast({
        title: 'Скрыли',
        description: 'Покажем снова, если разница изменится',
        variant: 'success',
        action: { label: 'Вернуть', onClick: () => show(divergence) },
      });
    });

  function addOperation({ account_id, currency, difference, diverged_at }: Divergence) {
    router.push({
      name: ROUTE_NAMES.NEW_TRANSACTION,
      query: {
        type: difference < 0 ? 'expense' : 'income',
        accountId: account_id,
        amount: String(Math.abs(difference)),
        currency,
        date: diverged_at,
      },
    });
  }

  return { divergences, isBusy, align, hide, addOperation };
}
