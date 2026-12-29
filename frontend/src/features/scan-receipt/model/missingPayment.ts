import {
  findSecondPartProblem,
  type SecondPartProblem,
} from '@/features/payment-group/model/paymentParts';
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

/** Подпись стоит в одной строке с кнопкой, поэтому короче общей. */
const SECOND_PART_HINTS: Record<SecondPartProblem, string> = {
  'no-account': 'Выберите второй счёт',
  'same-account': 'Выберите второй счёт',
  'no-amount': 'Введите сумму',
  'too-much': 'Сумма больше итога',
};

export function secondPartProblem(formData: ScanReceiptFormData, total: number): string | null {
  const { secondPart, accountId } = formData;
  if (!secondPart) return null;
  const problem = findSecondPartProblem({ total, primaryAccountId: accountId, secondPart });
  return problem && SECOND_PART_HINTS[problem];
}
