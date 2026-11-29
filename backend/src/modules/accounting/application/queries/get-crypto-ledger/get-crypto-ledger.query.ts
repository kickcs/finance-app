/** Операции пользователя со стороной в криптовалюте, от старых к новым: из них считается портфель. */
export class GetCryptoLedgerQuery {
  constructor(public readonly userId: string) {}
}

export interface CryptoLedgerEntry {
  id: string;
  type: string;
  categoryId: string;
  accountId: string;
  toAccountId: string | null;
  amount: number;
  currency: string;
  toAmount: number | null;
  toCurrency: string | null;
  isInformational: boolean;
  /** У корректировки значит «минус». */
  isDebtRelated: boolean;
  usdValue: number | null;
  date: Date;
}
