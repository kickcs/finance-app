import { computed, ref } from 'vue';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import {
  assignSegmentColors,
  formatRateTime,
  useCryptoPortfolio,
  type PortfolioPosition,
} from '@/entities/crypto';
import type { DonutSegment } from '@/widgets/analytics/donut-chart';

/** Тот же порог, что у бэкенда: остаток меньше него считается нулём. */
const QUANTITY_EPSILON = 1e-8;

const isOpen = (position: PortfolioPosition) => Math.abs(position.quantity) > QUANTITY_EPSILON;

/** Логика «Портфеля», общая для мобильной и десктопной страниц. */
export function usePortfolioPage() {
  const { userId } = useCurrentUser();
  const { portfolio, isLoading, error, refetch } = useCryptoPortfolio(userId);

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

  const showOpeningPosition = ref(false);
  // Форма монтируется при первом открытии и дальше живёт, чтобы шторка закрывалась с анимацией.
  const sheetRequested = ref(false);
  function openOpeningPosition() {
    sheetRequested.value = true;
    showOpeningPosition.value = true;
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
    showOpeningPosition,
    sheetRequested,
    openOpeningPosition,
  };
}
