import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { useAccounts } from '@/entities/account';
import type { Debt } from '@/entities/debt';
import { useProfile } from '@/shared/api/composables/useProfile';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useHaptics } from '@/shared/lib/haptics';
import { useToast } from '@/shared/ui';
import { pickSettleAccountId } from './settleAccount';
import { useSettleDebts, type SettlePartSubmit } from './useSettleDebts';

export type SettleSheetMode = 'money' | 'work';

/**
 * Всё, что экран делает с долгами одной стороны человека (или с одним долгом): две
 * кнопки внизу, пункты «⋯» и шторка с клавиатурой. Экран «Записка», экран долга и
 * десктопная панель отличаются только тем, какие долги сюда передают.
 */
export function useDebtSettleFlow(options: {
  /** Открытые долги одной стороны: у человека — все, у экрана долга — один. */
  debts: MaybeRefOrGetter<Debt[]>;
}) {
  const { userId } = useCurrentUser();
  const { accounts } = useAccounts(userId);
  const { defaultAccountId } = useProfile(userId);
  const { toast } = useToast();
  const { trigger } = useHaptics();
  const { isSettling, payAll, payPart, forgiveAll } = useSettleDebts(() => userId.value);

  const sheetMode = ref<SettleSheetMode>('money');
  const isSheetOpen = ref(false);

  const debts = computed(() => toValue(options.debts).filter((d) => !d.is_closed));
  const accountId = computed(() =>
    pickSettleAccountId(debts.value, accounts.value, defaultAccountId.value),
  );
  const accountName = (id: string) => accounts.value.find((a) => a.id === id)?.name ?? 'счёт';

  /** Без единого счёта записать нечего — говорим об этом, а не молчим кнопкой. */
  function requireAccount(): string | null {
    if (accountId.value) return accountId.value;
    toast({ title: 'Сначала заведите счёт', variant: 'error' });
    return null;
  }

  async function settleAll() {
    const id = requireAccount();
    if (!id || debts.value.length === 0) return;
    trigger('selection');
    await payAll(debts.value, id, accountName(id));
  }

  async function forgive() {
    const id = requireAccount();
    if (!id || debts.value.length === 0) return;
    await forgiveAll(debts.value, id);
  }

  function openSheet(mode: SettleSheetMode) {
    if (isSettling.value || debts.value.length === 0) return;
    trigger('selection');
    sheetMode.value = mode;
    isSheetOpen.value = true;
  }

  /** Шторка закрывается сразу: результат и «Отменить» придут тостом. */
  async function submitPart(payload: { debts: Debt[] } & SettlePartSubmit) {
    isSheetOpen.value = false;
    const { debts: target, ...submit } = payload;
    await payPart(target, submit);
  }

  return {
    debts,
    accounts,
    accountId,
    isSettling,
    isSheetOpen,
    sheetMode,
    settleAll,
    forgive,
    openPart: () => openSheet('money'),
    openWork: () => openSheet('work'),
    submitPart,
  };
}
