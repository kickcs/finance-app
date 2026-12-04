import { useStorage } from '@vueuse/core';

/** Пара обмена по ключам валют: «отдал → получил». */
export interface ExchangePair {
  gave: string;
  got: string;
}

const MAX_PAIRS = 4;
const STORAGE_KEY = 'ouro:exchange-pairs';

/** Свежая пара встаёт первой; та же пара не повторяется. */
export function rememberPair(pairs: readonly ExchangePair[], pair: ExchangePair): ExchangePair[] {
  const rest = pairs.filter((p) => p.gave !== pair.gave || p.got !== pair.got);
  return [pair, ...rest].slice(0, MAX_PAIRS);
}

/** Пары, которые можно повторить: отдаваемая валюта есть в этом месте. */
export function availablePairs(
  pairs: readonly ExchangePair[],
  heldCodes: readonly string[],
): ExchangePair[] {
  return pairs.filter((p) => heldCodes.includes(p.gave) && p.gave !== p.got);
}

/** Последние обмены живут на устройстве: это подсказка, а не данные. */
export function useExchangePairs() {
  const pairs = useStorage<ExchangePair[]>(STORAGE_KEY, []);
  function remember(pair: ExchangePair) {
    pairs.value = rememberPair(pairs.value, pair);
  }
  return { pairs, remember };
}
