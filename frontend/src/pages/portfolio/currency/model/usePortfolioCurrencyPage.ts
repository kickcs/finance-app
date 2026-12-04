import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useLazyOverlay } from '@/shared/lib/hooks/useLazyOverlay';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import {
  assignSegmentColors,
  formatRateTime,
  isOpenPosition,
  useCryptoPortfolio,
} from '@/entities/crypto';
import { useAccounts } from '@/entities/account';
import { useGroupedTransactions, useInfiniteTransactions } from '@/entities/transaction';
import { useTransactionEditFlow } from '@/features/edit-transaction';
import { describePosition } from '../../model/positionDisplay';
import { priceRuler } from './priceRuler';
import { holdingsOf } from './holdings';

/** Логика экрана одной криптовалюты, общая для мобильной и десктопной страниц. */
export function usePortfolioCurrencyPage() {
  const route = useRoute();
  const catalogId = computed(() => String(route.params.id ?? ''));
  const { userId } = useCurrentUser();
  const { portfolio, isLoading, error, refetch } = useCryptoPortfolio(userId);
  const { accounts } = useAccounts(userId);

  const position = computed(
    () => portfolio.value?.positions.find((p) => p.id === catalogId.value) ?? null,
  );
  const isOpen = computed(() => !!position.value && isOpenPosition(position.value));
  const isNotFound = computed(() => !!portfolio.value && !position.value);

  // Цвет тот же, что у сегмента кольца на «Портфеле».
  const color = computed(() => {
    const open = portfolio.value?.positions.filter(isOpenPosition) ?? [];
    return assignSegmentColors(open.map((p) => p.id)).get(catalogId.value) ?? null;
  });

  const display = computed(() => (position.value ? describePosition(position.value) : null));
  const ruler = computed(() =>
    position.value && !position.value.is_stablecoin && isOpen.value
      ? priceRuler(position.value.average_usd_price, position.value.usd_rate)
      : null,
  );
  const holdings = computed(() => (position.value ? holdingsOf(position.value) : []));
  const rateTime = computed(() =>
    position.value?.rate_updated_at ? formatRateTime(position.value.rate_updated_at) : null,
  );

  // Лента ждёт ключ валюты из портфеля: без фильтра она отдала бы все операции.
  const operations = useInfiniteTransactions(
    () => (position.value ? userId.value : null),
    () => (position.value ? { currency: position.value.code } : undefined),
  );

  // Дневной итог в разных валютах смысла не имеет — заголовки дня без суммы.
  const operationGroups = useGroupedTransactions(operations.transactions, {
    computeTotal: () => 0,
  });
  const editFlow = useTransactionEditFlow(userId);

  function accountName(id: string | null): string {
    if (!id) return 'Счёт';
    return accounts.value.find((a) => a.id === id)?.name ?? 'Счёт';
  }

  // Обмен с экрана монеты начинается с неё самой.
  const canExchange = computed(() => isOpen.value && (position.value?.quantity ?? 0) > 0);
  const exchange = useLazyOverlay();

  return {
    canExchange,
    exchange,
    portfolio,
    position,
    isOpen,
    isLoading,
    isNotFound,
    error,
    refetch,
    color,
    display,
    ruler,
    holdings,
    rateTime,
    operations,
    operationGroups,
    editFlow,
    accounts,
    accountName,
  };
}
