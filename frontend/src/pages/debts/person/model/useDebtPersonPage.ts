import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { goBackOr } from '@/app/router';
import { useAccounts } from '@/entities/account';
import {
  getDebtDisplayName,
  getDebtSplit,
  sortDebtsOldestFirst,
  useDebts,
  useInfiniteDebts,
  type Debt,
  type DebtDirection,
  type MutualPosition,
} from '@/entities/debt';
import { useOffsetDebts } from '@/features/offset-debts';
import { useDebtSettleFlow } from '@/features/pay-debt';
import { buildSharePayload, selectShareableDebts } from '@/features/share-debts';
import { useExchangeRates, useProfile } from '@/shared/api';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { formatMasked } from '@/shared/lib/format/currency';
import { isFeminineName, pastVerb, toDative } from '@/shared/lib/format/personName';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useHaptics } from '@/shared/lib/haptics';
import { useUserCurrency } from '@/shared/lib/hooks/useUserCurrency';
import { armSharedElement } from '@/shared/lib/view-transition';

export interface CurrencyAmount {
  currency: string;
  amount: number;
}

/** Суммы по валютам в порядке первого появления: у старшего долга валюта главная. */
function sumByCurrency(debts: Debt[], pick: (debt: Debt) => number): CurrencyAmount[] {
  const sums = new Map<string, number>();
  for (const debt of debts) {
    const currency = debt.currency || DEFAULT_CURRENCY;
    sums.set(currency, (sums.get(currency) ?? 0) + pick(debt));
  }
  return [...sums].map(([currency, amount]) => ({ currency, amount }));
}

/**
 * «Записка»: все долги одного человека в одну сторону и что с ними можно сделать.
 * Встречная сторона видна одной строкой — ради зачёта, а не как второй список.
 */
export function useDebtPersonPage() {
  const route = useRoute();
  const router = useRouter();
  const { userId } = useCurrentUser();
  const { trigger } = useHaptics();
  const { currency: userCurrency } = useUserCurrency();
  const { convert } = useExchangeRates(userCurrency);
  const { profile } = useProfile(userId);
  const { accounts } = useAccounts(userId);

  const personName = computed(() => String(route.params.person ?? ''));
  const direction = computed<DebtDirection>(() =>
    route.query.direction === 'taken' ? 'taken' : 'given',
  );
  const other = computed<DebtDirection>(() => (direction.value === 'given' ? 'taken' : 'given'));

  // Тот же ключ, что у главной: с колец экран рисуется из кэша, без заглушки.
  const { debts: active, isPending: activePending } = useDebts(userId, { status: 'active' });
  const closedQuery = useInfiniteDebts(
    userId,
    computed(() => ({ status: 'closed' as const, personName: personName.value })),
  );

  const personDebts = computed(() =>
    active.value.filter((d) => !d.is_closed && getDebtDisplayName(d) === personName.value),
  );
  const debts = computed(() =>
    sortDebtsOldestFirst(personDebts.value.filter((d) => d.debt_type === direction.value)),
  );
  const counterDebts = computed(() => personDebts.value.filter((d) => d.debt_type === other.value));
  const closedDebts = computed(() =>
    closedQuery.groups.value
      .flatMap((g) => g.debts)
      .filter((d) => d.debt_type === direction.value && getDebtDisplayName(d) === personName.value),
  );

  /** Пустой экран — только когда спросить больше некого: ни открытых, ни закрытых. */
  const isLoading = computed(
    () =>
      debts.value.length === 0 &&
      (activePending.value || (counterDebts.value.length === 0 && closedQuery.isLoading.value)),
  );
  const isSettled = computed(() => !isLoading.value && debts.value.length === 0);
  const isNotFound = computed(
    () => isSettled.value && closedDebts.value.length === 0 && counterDebts.value.length === 0,
  );

  const isPrivate = computed(() => personDebts.value.some((d) => d.is_private));
  const displayName = computed(() => (isPrivate.value ? '•••' : personName.value));
  const feminine = computed(() => isFeminineName(personName.value));
  const owes = computed(() => (feminine.value ? 'должна' : 'должен'));

  const headline = computed(() => {
    const name = displayName.value;
    if (direction.value === 'given') {
      return isSettled.value
        ? `${name} больше ничего не ${owes.value}`
        : `${name} ${owes.value} вам`;
    }
    const dative = isPrivate.value ? name : toDative(name);
    return isSettled.value ? `Вы больше ничего не должны ${dative}` : `Вы должны ${dative}`;
  });

  const remaining = computed(() => sumByCurrency(debts.value, (d) => d.remaining_amount));

  /** Полоса в одной валюте: разные валюты сводим к валюте пользователя. */
  const progress = computed(() => {
    const list = debts.value;
    if (list.length === 0) return null;
    const single = remaining.value.length === 1 ? remaining.value[0].currency : null;
    const to = (amount: number, debt: Debt) =>
      single ? amount : convert(amount, debt.currency || DEFAULT_CURRENCY);
    let total = 0;
    let paid = 0;
    let forgiven = 0;
    for (const debt of list) {
      const split = getDebtSplit(debt);
      total += to(debt.total_amount, debt);
      paid += to(split.paid, debt);
      forgiven += to(split.forgiven, debt);
    }
    return { total, paid, forgiven, currency: single ?? userCurrency.value };
  });

  /** «Вернул 500 000 из 3 400 000»: прощённое возвратом не считаем. */
  const progressCaption = computed(() => {
    const p = progress.value;
    if (!p || p.paid <= 0) return null;
    const money = (amount: number) =>
      formatMasked(amount, p.currency, isPrivate.value, { showSymbol: false });
    const verb = direction.value === 'given' ? pastVerb(personName.value, 'Вернул') : 'Вы отдали';
    // Разные валюты сведены к валюте пользователя — без кода число читалось бы как сумы долга.
    const code = remaining.value.length > 1 ? ` ${p.currency}` : '';
    return `${verb} ${money(p.paid)} из ${money(p.total)}${code}`;
  });

  /** Встречные долги по валютам: зачесть можно только в одной валюте. */
  const mutual = computed<MutualPosition[]>(() => {
    const mine = sumByCurrency(debts.value, (d) => d.remaining_amount);
    const theirs = new Map(
      sumByCurrency(counterDebts.value, (d) => d.remaining_amount).map((c) => [
        c.currency,
        c.amount,
      ]),
    );
    return mine.flatMap(({ currency, amount }) => {
      const counter = theirs.get(currency);
      if (!counter) return [];
      const given = direction.value === 'given' ? amount : counter;
      const taken = direction.value === 'given' ? counter : amount;
      return [{ currency, given, taken, offsetAmount: Math.min(given, taken) }];
    });
  });
  /** Встречный долг без пары в той же валюте — просто строка, без «Зачесть». */
  const counter = computed(() => sumByCurrency(counterDebts.value, (d) => d.remaining_amount));

  const counterLabel = computed(() => {
    if (direction.value === 'given') return `Вы тоже должны ${feminine.value ? 'ей' : 'ему'}`;
    return `${displayName.value} тоже ${owes.value} вам`;
  });

  // --- Расчёты ---
  const settle = useDebtSettleFlow({ debts });

  // --- Зачёт ---
  const { isOffsetting, offsetDebts } = useOffsetDebts(userId);
  const offsetPosition = ref<MutualPosition | null>(null);
  const isOffsetOpen = ref(false);

  function openOffset(position: MutualPosition) {
    trigger('selection');
    offsetPosition.value = position;
    isOffsetOpen.value = true;
  }

  async function confirmOffset() {
    if (!offsetPosition.value) return;
    if (await offsetDebts(personName.value, offsetPosition.value.currency)) {
      isOffsetOpen.value = false;
      offsetPosition.value = null;
    }
  }

  // --- Меню, история, поделиться ---
  const isMenuOpen = ref(false);
  const isHistoryOpen = ref(false);
  const isShareOpen = ref(false);

  const sharePayload = computed(() =>
    buildSharePayload({
      personName: personName.value,
      currency: userCurrency.value,
      debts: personDebts.value,
      ownerName: profile.value?.name ?? null,
      convert,
    }),
  );
  const hiddenShareCount = computed(
    () => personDebts.value.length - selectShareableDebts(personDebts.value).length,
  );

  function openMenu() {
    trigger('selection');
    isMenuOpen.value = true;
  }

  function openHistory() {
    trigger('selection');
    isHistoryOpen.value = true;
  }

  // --- Переходы ---
  function openDebt(debt: Debt) {
    armSharedElement(`debt-${debt.id}`);
    router.push({ name: ROUTE_NAMES.DEBT_DETAIL, params: { id: debt.id } });
  }

  /** «Дать ещё» / «Взять ещё»: новый долг с тем же человеком и направлением. */
  function addDebt() {
    trigger('selection');
    router.push({
      name: ROUTE_NAMES.NEW_TRANSACTION,
      query: { type: 'debt', person: personName.value, debtType: direction.value },
    });
  }

  function openClosed() {
    router.push({
      name: ROUTE_NAMES.DEBTS_LIST,
      query: { person: personName.value, status: 'closed' },
    });
  }

  function goBack() {
    goBackOr({ name: ROUTE_NAMES.DEBTS_LIST });
  }

  return {
    personName,
    displayName,
    direction,
    sharedKey: computed(() => `${personName.value}_${direction.value}`),
    feminine,
    isPrivate,
    isLoading,
    isSettled,
    isNotFound,
    headline,
    debts,
    closedDebts,
    closedTotal: computed(() => sumByCurrency(closedDebts.value, (d) => d.total_amount)),
    remaining,
    progress,
    progressCaption,
    mutual,
    counter,
    counterLabel,
    accounts,

    settle,

    isOffsetOpen,
    offsetPosition,
    isOffsetting,
    openOffset,
    confirmOffset,

    isMenuOpen,
    isHistoryOpen,
    isShareOpen,
    sharePayload,
    hiddenShareCount,
    openMenu,
    openHistory,

    openDebt,
    addDebt,
    openClosed,
    goBack,
  };
}
