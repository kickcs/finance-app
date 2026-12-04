import { computed, ref } from 'vue';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import {
  assignSegmentColors,
  formatRateTime,
  isOpenPosition as isOpen,
  useCryptoPortfolio,
  usePortfolioHistory,
  type PortfolioPosition,
} from '@/entities/crypto';
import type { DonutSegment } from '@/widgets/analytics/donut-chart';
import type { PlaceChoice } from '@/features/add-crypto/model/places';

/** С чем открыть шторку «Добавить крипту». */
export interface AddCryptoRequest {
  place: PlaceChoice | null;
  existingAccount: boolean;
}

/** Логика «Портфеля», общая для мобильной и десктопной страниц. */
export function usePortfolioPage() {
  const { userId } = useCurrentUser();
  const { portfolio, isLoading, error, refetch } = useCryptoPortfolio(userId);
  const { points: historyPoints, isLoading: isHistoryLoading } = usePortfolioHistory(userId);

  const positions = computed(() => portfolio.value?.positions ?? []);
  const openPositions = computed(() => positions.value.filter(isOpen));
  // Проданная целиком валюта остаётся в ответе ради реализованной прибыли, но доли у неё нет.
  const closedPositions = computed(() => positions.value.filter((p) => !isOpen(p)));

  const colors = computed(() => assignSegmentColors(openPositions.value.map((p) => p.id)));
  const colorOf = (position: PortfolioPosition) => colors.value.get(position.id) ?? null;

  const segments = computed<DonutSegment[]>(() => {
    const valued = openPositions.value.filter((p) => (p.usd_value ?? 0) > 0);
    const total = valued.reduce((sum, p) => sum + p.usd_value!, 0);
    // Доли пересчитаны из стоимостей, а не взяты округлёнными: иначе дуги не сходятся в 360°.
    return valued.map((p) => ({
      id: p.id,
      label: p.symbol,
      value: p.usd_value!,
      percent: (p.usd_value! / total) * 100,
      color: colorOf(p)!,
    }));
  });

  const missingRateSymbols = computed(() =>
    openPositions.value.filter((p) => p.usd_value === null).map((p) => p.symbol),
  );

  const rateTime = computed(() =>
    portfolio.value?.rate_updated_at ? formatRateTime(portfolio.value.rate_updated_at) : null,
  );

  const isEmpty = computed(() => !!portfolio.value && positions.value.length === 0);

  // Пока ряд грузится, карточку не показываем: иначе мигнуло бы «появится через 7 дней».
  const showValueChart = computed(() => !isHistoryLoading.value && openPositions.value.length > 0);

  const showAddCrypto = ref(false);
  // Форма монтируется при первом открытии и дальше живёт, чтобы шторка закрывалась с анимацией.
  const sheetRequested = ref(false);
  const addCryptoRequest = ref<AddCryptoRequest>({ place: null, existingAccount: false });
  function openAddCrypto(request: Partial<AddCryptoRequest> = {}) {
    addCryptoRequest.value = {
      place: request.place ?? null,
      existingAccount: !!request.existingAccount,
    };
    sheetRequested.value = true;
    showAddCrypto.value = true;
  }

  return {
    portfolio,
    isLoading,
    error,
    refetch,
    openPositions,
    closedPositions,
    segments,
    colorOf,
    missingRateSymbols,
    rateTime,
    isEmpty,
    historyPoints,
    showValueChart,
    showAddCrypto,
    sheetRequested,
    addCryptoRequest,
    openAddCrypto,
  };
}
