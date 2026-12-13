export interface Currency {
  code: string;
  name: string;
  symbol: string;
  flag: string; // Emoji flag
}

/** Перевод суммы из валюты `fromCurrency` в валюту пользователя. */
export type CurrencyConverter = (amount: number, fromCurrency: string) => number;
