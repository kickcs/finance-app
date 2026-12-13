import { computed } from 'vue';
import { useTimestamp } from '@vueuse/core';
import { useAnalyticsStats } from '@/entities/transaction';
import { toLocalISODate } from '@/shared/lib/date';
import { sumConverted } from './sumConverted';
import type { CurrencyConverter } from '@/entities/currency';

/**
 * Расходы за сегодня в валюте пользователя. Тот же запрос аналитики, что и у месяца,
 * поэтому переводы, долги и информационные операции считаются одинаково.
 */
export function useTodayExpense(convert: CurrencyConverter) {
  // Строка меняется только в полночь, так что запрос не перезапускается каждые 5 минут.
  const timestamp = useTimestamp({ interval: 5 * 60_000 });
  const today = computed(() => toLocalISODate(new Date(timestamp.value)));

  const { expenseByCurrency, isLoading } = useAnalyticsStats({
    startDate: today,
    endDate: today,
  });

  return {
    todayExpense: computed(() => sumConverted(expenseByCurrency.value, convert)),
    isLoading,
  };
}
