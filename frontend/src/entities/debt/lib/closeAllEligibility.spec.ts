import { describe, it, expect } from 'vitest';
import { makeDebt } from '@/test/fixtures/debt';
import { hasMixedCurrencies } from './closeAllEligibility';

const given = (currency: string) => makeDebt({ debt_type: 'given', currency });

describe('hasMixedCurrencies', () => {
  it('одна валюта — не смешанные', () => {
    expect(hasMixedCurrencies([given('UZS'), given('UZS')])).toBe(false);
  });

  it('две валюты — смешанные', () => {
    expect(hasMixedCurrencies([given('UZS'), given('USD')])).toBe(true);
  });

  it('пустая валюта считается валютой по умолчанию', () => {
    expect(hasMixedCurrencies([given(''), given('UZS')])).toBe(false);
  });
});
