import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';
import { currencyDecimals } from '@/shared/lib/format/currency';
import { applyKeypadKey, draftFromAmount, parseKeypadDraft, type KeypadKey } from './keypad';

/**
 * Сумма с `AmountKeypad`: число остаётся источником правды, а черновик хранит набранное
 * («12,» и «12,0»), которого в числе нет. Отдайте `draft` в `KeypadAmountInput`.
 */
export function useKeypadAmount(amount: Ref<number>, currency: MaybeRefOrGetter<string>) {
  const fractionDigits = computed(() => currencyDecimals(toValue(currency)));
  const draft = ref(draftFromAmount(amount.value));

  // Пока набирают, число — эхо черновика; расходятся они только при установке суммы извне.
  watch(amount, (value) => {
    if (parseKeypadDraft(draft.value) !== value) draft.value = draftFromAmount(value);
  });
  // Сумма при смене валюты может не измениться (0 → 0), а набранная «0,» в сумах не нужна.
  watch(fractionDigits, () => (draft.value = draftFromAmount(amount.value)));

  function press(key: KeypadKey) {
    draft.value = applyKeypadKey(draft.value, key, fractionDigits.value);
    amount.value = parseKeypadDraft(draft.value);
  }

  return { draft, fractionDigits, press };
}
