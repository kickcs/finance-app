export class IssueDebtCommand {
  constructor(
    public readonly userId: string,
    public readonly data: {
      /** Id долга и его операции придумывает клиент: повтор с ними ничего не пишет. */
      id: string;
      /** Нет операции — деньги не двигаются. */
      transactionId?: string;
      debtType: 'given' | 'taken';
      personName: string;
      amount: number;
      currency: string;
      accountId?: string;
      date: Date;
      name?: string;
      description?: string;
      isPrivate?: boolean;
      nextPaymentDate?: Date;
      feeAmount: number;
    },
  ) {}
}
