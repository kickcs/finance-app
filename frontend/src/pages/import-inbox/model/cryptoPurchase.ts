import type { ImportedTransactionType } from '@/entities/imported-transaction';
import type { PlaceTarget } from '@/features/add-crypto/model/places';

const P2P = /p2p/i;

/** Цвет «Покупки криптовалюты» в выборе типа и в подсказке. */
export const CRYPTO_PURCHASE_COLOR = '#26A17B';

/**
 * Подсказать «Купил криптовалюту»: P2P-списание чаще всего и есть покупка у продавца на бирже.
 * Только для расхода — на поступлении её не купить.
 */
export function suggestsCryptoPurchase(input: {
  importType: ImportedTransactionType;
  reviewType: 'expense' | 'income' | 'transfer';
  merchant: string | null;
  description: string;
}): boolean {
  if (input.importType !== 'expense' || input.reviewType !== 'expense') return false;
  return [input.merchant, input.description].some((text) => !!text && P2P.test(text));
}

/** Строка под билетом: что станет со счётом места при подтверждении. */
export function placeNote(target: PlaceTarget | null): string | null {
  if (!target) return null;
  if (target.kind === 'new') {
    return `Счёт «${target.name}» появится сам, в портфеле его будет видно сразу.`;
  }
  return `Криптовалюта ляжет на ваш счёт «${target.account.name}».`;
}
