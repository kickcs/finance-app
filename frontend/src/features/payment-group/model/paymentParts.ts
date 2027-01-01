import { firstPartAmount } from '@/entities/transaction/lib/paymentGroup';
import { roundAmount } from '@/shared/lib/format/currency';

/** Вторая часть операции, оплаченной с двух счетов. Счёт может быть ещё не выбран. */
export interface SecondPart {
  accountId: string | null;
  amount: number;
}

export interface PaymentParts {
  total: number;
  primaryAmount: number;
  secondAmount: number;
}

export interface ResolvePartsInput {
  /** `total` — итог задан пользователем; `primary` — первая часть закреплена (банк), итог растёт. */
  anchor: 'total' | 'primary';
  total: number;
  primaryFixed?: number;
  secondAmount: number;
  /** Точность разности: 0.3 − 0.1 в float даёт 0.19999999999999998. */
  currency?: string;
}

export function resolveParts({
  anchor,
  total,
  primaryFixed = 0,
  secondAmount,
  currency,
}: ResolvePartsInput): PaymentParts {
  if (anchor === 'primary') {
    return {
      total: roundAmount(primaryFixed + secondAmount, currency),
      primaryAmount: primaryFixed,
      secondAmount,
    };
  }
  return { total, primaryAmount: firstPartAmount(total, secondAmount, currency), secondAmount };
}

export type SecondPartProblem = 'no-account' | 'same-account' | 'no-amount' | 'too-much';

interface SecondPartCheck {
  total: number;
  primaryAccountId: string | null;
  secondPart: SecondPart;
}

export function findSecondPartProblem({
  total,
  primaryAccountId,
  secondPart,
}: SecondPartCheck): SecondPartProblem | null {
  if (!secondPart.accountId) return 'no-account';
  if (secondPart.accountId === primaryAccountId) return 'same-account';
  if (!(secondPart.amount > 0)) return 'no-amount';
  return secondPart.amount >= total ? 'too-much' : null;
}

const PROBLEM_MESSAGES: Record<SecondPartProblem, string> = {
  'no-account': 'Выберите второй счёт',
  'same-account': 'Второй счёт должен отличаться от первого',
  'no-amount': 'Введите сумму второй части',
  'too-much': 'Вторая часть должна быть меньше суммы операции',
};

/** Сообщение об ошибке для пользователя или `null`, если вторая часть корректна. */
export function validateSecondPart(check: SecondPartCheck): string | null {
  const problem = findSecondPartProblem(check);
  return problem && PROBLEM_MESSAGES[problem];
}

/** Поля тела `create`: первая часть уходит в `amount`, вторая — в `second_part`. */
export function buildSecondPartPayload(
  total: number,
  secondPart: SecondPart | null,
  currency?: string,
): { amount: number; second_part?: { account_id: string; amount: number } } {
  if (!secondPart) return { amount: total };
  if (!secondPart.accountId) throw new Error('Вторая часть оплаты без счёта');
  return {
    amount: resolveParts({ anchor: 'total', total, secondAmount: secondPart.amount, currency })
      .primaryAmount,
    second_part: { account_id: secondPart.accountId, amount: secondPart.amount },
  };
}
