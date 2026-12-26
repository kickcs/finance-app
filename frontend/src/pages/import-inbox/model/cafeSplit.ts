import type { Category } from '@/entities/category';
import { formatCurrency } from '@/shared/lib/format/currency';

export const CAFE_THRESHOLD_PRESETS = [50_000, 100_000, 200_000, 500_000] as const;

/** Готовые суммы подобраны под сум: в других валютах порог задают только свой. */
const PRESET_CURRENCY = 'UZS';
const DEFAULT_THRESHOLD = 100_000;

const CAFE_ICONS = new Set(['restaurant', 'local_cafe', 'local_pizza']);
// «кафель» — ремонт, а «бар» ловим целым словом: иначе сюда попал бы «барбершоп».
const CAFE_NAME =
  /кафе(?!л)|ресторан|кофе|столовая|общепит|фаст-?фуд|пицц|суши|чайхан|cafe|coffee|restaurant|(^|[^\p{L}])бар(ы)?(?![\p{L}])/iu;

/** У своей категории вместо встроенного id — UUID, поэтому узнаём её по иконке и имени. */
export function isCafeCategory(category: Pick<Category, 'id' | 'name' | 'icon'>): boolean {
  return (
    category.id === 'cafe' || CAFE_ICONS.has(category.icon ?? '') || CAFE_NAME.test(category.name)
  );
}

export function cafeThresholdPresets(currency: string): readonly number[] {
  return currency === PRESET_CURRENCY ? CAFE_THRESHOLD_PRESETS : [];
}

/** Действующий порог: `null` — не спрашивать. Нет настройки — порог по умолчанию. */
export function resolveCafeThreshold(
  stored: number | null | undefined,
  currency: string,
): number | null {
  if (stored !== undefined) return stored;
  return currency === PRESET_CURRENCY ? DEFAULT_THRESHOLD : null;
}

/** «100 000 сум», для остальных валют — как везде в приложении. */
export function thresholdAmount(threshold: number, currency: string): string {
  return currency === PRESET_CURRENCY
    ? `${formatCurrency(threshold, currency, { showSymbol: false })} сум`
    : formatCurrency(threshold, currency);
}
