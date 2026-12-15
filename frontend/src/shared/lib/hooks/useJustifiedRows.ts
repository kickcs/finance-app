import {
  computed,
  ref,
  toValue,
  type ComponentPublicInstance,
  type ComputedRef,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import { useEventListener, useResizeObserver } from '@vueuse/core';
import { packJustifiedRows } from '@/shared/lib/layout/justifyRows';
import { measureTextWidth, resolveFont } from '@/shared/lib/layout/measureTextWidth';

/**
 * Чипы, разложенные по рядам так, чтобы каждый ряд заполнял ширину контейнера.
 *
 * Формула упаковки живёт отдельно (`packJustifiedRows`) и покрыта тестами; здесь
 * — только добыча чисел для неё: ширина контейнера, шрифт и хром чипа.
 */

/** Паддинги + рамка + иконка + зазор, пока ни один чип не измерен. */
const DEFAULT_CHROME = 48;
/** Иконка `size="sm"` или аватар `size="xs"`, когда собственный замер недоступен. */
const DEFAULT_ICON = 16;
/**
 * Предел добора ширины на чип. Балансировка почти всегда оставляет ряду
 * небольшой дефицит, и он растворяется в паддингах. Но когда число рядов задано
 * жёстко (пять чипов, по два в ряд — третий ряд неизбежно одиночный), без
 * предела одинокий чип растянулся бы на всю ширину экрана. Лучше оставить
 * недобор, чем показать такой чип.
 */
const DEFAULT_MAX_GROW = 96;

/**
 * Ширины подписей переживают перемонтирование страницы и пикеров: на входе в
 * «Новую транзакцию» canvas мерил одни и те же названия категорий заново.
 * Ключ включает шрифт — при его смене прежние числа не годятся.
 */
const widthCache = new Map<string, number>();
/** Растёт при догрузке шрифтов: ширины, снятые фолбэк-шрифтом под тем же ключом, не годятся. */
const fontEpoch = ref(0);

function cachedTextWidth(text: string, font: string): number {
  const key = `${font}\u0000${text}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  const width = measureTextWidth(text, font);
  widthCache.set(key, width);
  return width;
}

export interface JustifiedChip<T> {
  item: T;
  /** Предел роста чипа в пикселях — натуральная ширина плюс допуск. */
  maxWidth: number;
}

export function useJustifiedRows<T>(
  items: MaybeRefOrGetter<T[]>,
  labelOf: (item: T) => string,
  options: { gap?: number; chromeFallback?: number; maxGrow?: number } = {},
): {
  containerRef: Ref<HTMLElement | null>;
  chipRef: (el: Element | ComponentPublicInstance | null) => void;
  rows: ComputedRef<JustifiedChip<T>[][]>;
  measure: () => void;
} {
  const gap = options.gap ?? 6;
  const maxGrow = options.maxGrow ?? DEFAULT_MAX_GROW;

  const containerRef = ref<HTMLElement | null>(null);
  const containerWidth = ref(0);
  const font = ref('');
  const chrome = ref(options.chromeFallback ?? DEFAULT_CHROME);
  const chromeMeasured = ref(false);

  let pendingChip: HTMLElement | null = null;
  let measuredOnce = false;
  let chromeMeasureFrame = 0;

  /**
   * Читаем хром чипа с живого узла и только после того, как раскладка уже
   * случилась (в колбэке ResizeObserver): getComputedStyle и getBoundingClientRect
   * в монтировании форсили пересчёт стилей прямо в кадре слайд-перехода.
   * Паддинги, рамка, зазор и иконка не зависят от `flex-grow`, поэтому читать их
   * можно и с уже растянутого чипа.
   */
  function readChrome(node: HTMLElement): number | null {
    const style = getComputedStyle(node);
    const box =
      parseFloat(style.paddingLeft) +
      parseFloat(style.paddingRight) +
      parseFloat(style.borderLeftWidth) +
      parseFloat(style.borderRightWidth);
    if (!Number.isFinite(box) || box <= 0) return null;

    // Ведущий элемент чипа не обязан быть иконкой: у чипа человека это аватар —
    // обычный `div`. Явная пометка важнее тега.
    const icon = node.querySelector('[data-chip-lead]') ?? node.querySelector('svg');
    const iconWidth = icon ? icon.getBoundingClientRect().width || DEFAULT_ICON : 0;
    const columnGap = parseFloat(style.columnGap) || 0;

    return box + iconWidth + (iconWidth ? columnGap : 0);
  }

  function measure() {
    const el = containerRef.value;
    if (!el) return;

    // Сначала все чтения, потом записи — один пересчёт на оба замера.
    // Пиксель запаса: `clientWidth` округляет, и на дробной ширине контейнера
    // (343.5 → 344) ряд, посчитанный как «влез ровно», вылезал бы за край —
    // чипы `shrink-0`, сжаться им нечем. `clientWidth`, а не
    // `getBoundingClientRect`: тот учитывает `scale(0.98)` слайд-перехода.
    const size = Math.max(0, el.clientWidth - 1);
    const resolved = resolveFont(el);
    const nextChrome = !chromeMeasured.value && pendingChip ? readChrome(pendingChip) : null;

    if (resolved) font.value = resolved;
    containerWidth.value = size;
    if (nextChrome !== null) {
      chrome.value = nextChrome;
      chromeMeasured.value = true;
    }
    measuredOnce = true;
  }

  function chipRef(el: Element | ComponentPublicInstance | null) {
    if (chromeMeasured.value) return;
    const node = (el as ComponentPublicInstance | null)?.$el ?? el;
    if (!(node instanceof HTMLElement)) return;
    pendingChip = node;
    // Чип появился уже после первого замера (например, список догрузился) —
    // домерим на следующем кадре, когда браузер сам разложит новый узел.
    if (measuredOnce && chromeMeasured.value === false && !chromeMeasureFrame) {
      chromeMeasureFrame = requestAnimationFrame(() => {
        chromeMeasureFrame = 0;
        measure();
      });
    }
  }

  // Первый колбэк ResizeObserver приходит после раскладки, но до отрисовки:
  // ширина известна, а форсировать layout из монтирования не нужно.
  useResizeObserver(containerRef, measure);

  // Метрики шрифта до его загрузки врут — пересчитываем, когда шрифт догрузится.
  // Не через fonts.ready: при загруженных шрифтах он резолвится сразу и форсирует layout.
  useEventListener(
    () => (typeof document === 'undefined' ? undefined : document.fonts),
    'loadingdone',
    () => {
      widthCache.clear();
      fontEpoch.value++;
      measure();
    },
  );

  const widths = computed(() => {
    const list = toValue(items);
    const currentFont = font.value;
    void fontEpoch.value;
    // До замера шрифта canvas мерил бы дефолтным шрифтом впустую, а после
    // замера — заново и уже с очисткой кэша. Пока шрифт неизвестен, ширины
    // даёт вырожденная раскладка в один ряд.
    if (!currentFont) return list.map(() => 0);
    return list.map((item) => chrome.value + cachedTextWidth(labelOf(item), currentFont));
  });

  const rows = computed<JustifiedChip<T>[][]>(() => {
    const list = toValue(items);
    const itemWidths = widths.value;
    return packJustifiedRows(itemWidths, containerWidth.value, gap).map((row) =>
      row.map((index) => ({ item: list[index], maxWidth: itemWidths[index] + maxGrow })),
    );
  });

  return { containerRef, chipRef, rows, measure };
}
