import type { Participant, ScanReceiptFormData } from './types';

export type PaymentField = 'payer' | 'account' | 'category' | 'extra';

/** Чего не хватает для записи: подпись, кнопка и место, куда она ведёт. */
export interface MissingPayment {
  hint: string;
  action: string;
  target: Extract<PaymentField, 'account' | 'category'> | 'my-items' | 'items';
}

interface PaymentState {
  formData: ScanReceiptFormData;
  /** Другой плательщик; `null` — платил владелец счёта. */
  payer: Participant | null;
  myShareTotal: number;
  totalAmount: number;
}

export function findMissingPayment(state: PaymentState): MissingPayment | null {
  const { formData, payer, myShareTotal, totalAmount } = state;
  if (!formData.accountId) return { hint: 'Выберите счёт', action: 'Выбрать', target: 'account' };
  if (payer) {
    if (myShareTotal > 0) return null;
    return { hint: 'У вас нет позиций', action: 'Отметить', target: 'my-items' };
  }
  if (!formData.categoryId) {
    return { hint: 'Выберите категорию', action: 'Выбрать', target: 'category' };
  }
  if (!(totalAmount > 0)) return { hint: 'Чек на ноль', action: 'Поправить', target: 'items' };
  const hint = secondPartProblem(formData, totalAmount);
  return hint ? { hint, action: 'Показать', target: 'account' } : null;
}

export function secondPartProblem(formData: ScanReceiptFormData, total: number): string | null {
  const { secondPart, accountId } = formData;
  if (!secondPart) return null;
  if (!secondPart.accountId || secondPart.accountId === accountId) return 'Выберите второй счёт';
  if (!(secondPart.amount > 0)) return 'Введите сумму';
  return secondPart.amount >= total ? 'Сумма больше итога' : null;
}
