import { ValueObject } from '../../../../shared/domain/base';
import { Currency } from '../../../../shared/domain/value-objects';

interface CurrencyPairProps {
  baseCurrency: string;
  targetCurrency: string;
}

/**
 * CurrencyPair Value Object
 * Represents a pair of currencies for exchange rate operations
 */
export class CurrencyPair extends ValueObject<CurrencyPairProps> {
  private constructor(props: CurrencyPairProps) {
    super(props);
  }

  static create(baseCurrency: string, targetCurrency: string): CurrencyPair {
    if (!baseCurrency || !targetCurrency) {
      throw new Error('Currency codes cannot be null or empty');
    }

    const base = CurrencyPair.parseCode(baseCurrency, 'base');
    const target = CurrencyPair.parseCode(targetCurrency, 'target');

    if (base === target) {
      throw new Error('Base and target currencies must be different');
    }

    return new CurrencyPair({ baseCurrency: base, targetCurrency: target });
  }

  private static parseCode(code: string, side: 'base' | 'target'): string {
    try {
      return Currency.create(code).code;
    } catch {
      throw new Error(`Invalid ${side} currency code: ${code}`);
    }
  }

  get baseCurrency(): string {
    return this.props.baseCurrency;
  }

  get targetCurrency(): string {
    return this.props.targetCurrency;
  }

  /**
   * Returns the composite key string for this currency pair
   */
  toKey(): string {
    return `${this.props.baseCurrency}:${this.props.targetCurrency}`;
  }

  /**
   * Returns the inverse currency pair
   */
  inverse(): CurrencyPair {
    return CurrencyPair.create(this.props.targetCurrency, this.props.baseCurrency);
  }

  toString(): string {
    return `${this.props.baseCurrency}/${this.props.targetCurrency}`;
  }
}
