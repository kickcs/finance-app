import { isFiatCurrencyCode, roundAmount } from '@/shared/lib/format/currency';
import type { TransactionFormData } from './useTransactionForm';

function isCrypto(currency: string | null): boolean {
  return !!currency && !isFiatCurrencyCode(currency);
}

/** Сторона в криптовалюте: комиссию сети отражает сумма зачисления, отдельной комиссии нет. */
export function hasCryptoSide(currency: string, toCurrency: string | null): boolean {
  return isCrypto(currency) || isCrypto(toCurrency);
}

/** Комиссия перевода в валюте списания; 0 — комиссии нет. */
export function transferFee(
  formData: Pick<
    TransactionFormData,
    'type' | 'amount' | 'currency' | 'toCurrency' | 'feeAmount' | 'feeType'
  >,
): number {
  if (formData.type !== 'transfer' || formData.feeAmount <= 0) return 0;
  if (hasCryptoSide(formData.currency, formData.toCurrency)) return 0;
  return formData.feeType === 'percent'
    ? roundAmount((formData.amount * formData.feeAmount) / 100, formData.currency)
    : formData.feeAmount;
}
