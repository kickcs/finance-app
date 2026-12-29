import type { AccountWithBalances } from '@/entities/account';
import type { PaymentPartView } from '@/entities/transaction/model/types';
import { roundAmount } from '@/shared/lib/format/currency';
import type { PaymentParts, SecondPart } from './paymentParts';

/** Счета, которыми можно оплатить вторую часть: не первый и с балансом в валюте операции. */
export function secondPartCandidates(
  accounts: AccountWithBalances[],
  primaryAccountId: string | null,
  currency: string,
): AccountWithBalances[] {
  return accounts.filter(
    (account) =>
      account.id !== primaryAccountId && account.balances.some((b) => b.currency === currency),
  );
}

/** Новая вторая часть: единственный подходящий счёт подставляем сразу, из нескольких выбирает пользователь. */
export function startSecondPart(candidates: AccountWithBalances[], amount = 0): SecondPart {
  return { accountId: candidates.length === 1 ? candidates[0].id : null, amount };
}

export function balanceIn(account: AccountWithBalances | undefined, currency: string): number {
  return account?.balances.find((b) => b.currency === currency)?.balance ?? 0;
}

/** Вторая часть, чей счёт перестал подходить, теряет его; без единого подходящего счёта её нет. */
export function fitSecondPart(
  part: SecondPart,
  candidates: AccountWithBalances[],
): SecondPart | null {
  if (candidates.length === 0) return null;
  if (candidates.some((account) => account.id === part.accountId)) return part;
  return startSecondPart(candidates, part.amount);
}

/** Остаток на счёте после списания; меньше нуля — денег не хватает. */
export function balanceAfter(
  account: AccountWithBalances,
  spent: number,
  currency: string,
): number {
  return roundAmount(balanceIn(account, currency) - spent, currency);
}

/** Доли полоски `PaymentSplitBar`: ещё не выбранный счёт подписан по месту. */
export function partSegments(
  primary: AccountWithBalances | undefined,
  second: AccountWithBalances | undefined,
  { primaryAmount, secondAmount }: Pick<PaymentParts, 'primaryAmount' | 'secondAmount'>,
): [PaymentPartView, PaymentPartView] {
  return [
    { label: primary?.name ?? 'Первый счёт', amount: primaryAmount, color: primary?.color },
    { label: second?.name ?? 'Второй счёт', amount: secondAmount, color: second?.color },
  ];
}
