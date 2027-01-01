import type { PaymentSecondPart } from '../../../../accounting/application/commands/create-transaction/create-transaction.command';

export class SplitExpenseCommand {
  constructor(
    public readonly userId: string,
    public readonly expense: {
      /** Id придумывает клиент: повтор с ним ничего не пишет. */
      id: string;
      accountId: string;
      categoryId: string;
      amount: number;
      currency: string;
      date: Date;
      description?: string;
      secondPart?: PaymentSecondPart;
    },
    public readonly participants: readonly { personName: string; amount: number; name?: string }[],
  ) {}
}
