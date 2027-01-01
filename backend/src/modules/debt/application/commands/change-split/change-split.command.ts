import type { UpdateTransactionCommand } from '../../../../accounting/application/commands/update-transaction/update-transaction.command';

/** Разница, а не полный список: участник, которого здесь нет, не меняется. */
export class ChangeSplitCommand {
  constructor(
    public readonly userId: string,
    public readonly transactionId: string,
    public readonly expense: UpdateTransactionCommand['data'] | undefined,
    public readonly add: readonly {
      id: string;
      personName: string;
      amount: number;
      name?: string;
    }[],
    public readonly update: readonly { debtId: string; personName?: string; amount?: number }[],
    public readonly remove: readonly string[],
  ) {}
}
