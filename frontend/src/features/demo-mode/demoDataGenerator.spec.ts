import { describe, it, expect } from 'vitest';
import { generateDemoData } from './model/demoDataGenerator';

describe('generateDemoData — кредитная карта', () => {
  it('демо-транзакции не вешаются на кредитку', () => {
    const { transactions } = generateDemoData();
    expect(transactions.every((t) => t.accountIndex < 2)).toBe(true);
  });
});
