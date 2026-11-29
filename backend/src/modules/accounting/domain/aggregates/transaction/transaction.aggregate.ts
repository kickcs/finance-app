import { AggregateRoot } from '../../../../../shared/domain/base';
import { Money, isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';
import { TransactionType } from '../../value-objects';
import { OPENING_POSITION_CATEGORY_ID } from '../../constants/default-categories';
import {
  TransactionCreatedEvent,
  TransactionUpdatedEvent,
  TransactionDeletedEvent,
  TransferCompletedEvent,
} from '../../events';

export interface TransactionProps {
  id: string;
  userId: string;
  accountId: string;
  categoryId: string;
  amount: Money;
  type: TransactionType;
  description: string | null;
  date: Date;
  isDebtRelated: boolean;
  isInformational: boolean;
  debtId: string | null;
  toAccountId: string | null;
  toAmount: Money | null;
  /** Общий id двух частей одной операции, оплаченной с двух счетов. */
  paymentGroupId: string | null;
  /** Общий id записей одного расчёта по долгу; ставится при создании и больше не меняется. */
  settlementId: string | null;
  /** Стоимость в USD на момент записи; только у операций со стороной в криптовалюте (ADR 0003). */
  usdValue?: number | null;
  createdAt: Date;
}

/** Сторона операции: списание или зачисление. */
export interface MoneySide {
  amount: number;
  currency: string;
}

/**
 * Transaction Aggregate Root
 */
export class Transaction extends AggregateRoot<string> {
  private _userId: string;
  private _accountId: string;
  private _categoryId: string;
  private _amount: Money;
  private _type: TransactionType;
  private _description: string | null;
  private _date: Date;
  private _isDebtRelated: boolean;
  private _isInformational: boolean;
  private _debtId: string | null;
  private _toAccountId: string | null;
  private _toAmount: Money | null;
  private _paymentGroupId: string | null;
  private readonly _settlementId: string | null;
  private _usdValue: number | null;
  /** Суммы или валюты поменялись после последней оценки, либо операция ещё не оценена. */
  private _valuationStale: boolean;
  private _createdAt: Date;

  private constructor(props: TransactionProps) {
    super(props.id);
    this._userId = props.userId;
    this._accountId = props.accountId;
    this._categoryId = props.categoryId;
    this._amount = props.amount;
    this._type = props.type;
    this._description = props.description;
    this._date = props.date;
    this._isDebtRelated = props.isDebtRelated;
    this._isInformational = props.isInformational;
    this._debtId = props.debtId;
    this._toAccountId = props.toAccountId;
    this._toAmount = props.toAmount;
    this._paymentGroupId = props.paymentGroupId;
    this._settlementId = props.settlementId;
    this._usdValue = props.usdValue ?? null;
    this._valuationStale = false;
    this._createdAt = props.createdAt;
  }

  /** Новая операция ещё не оценена. */
  private static fresh(props: TransactionProps): Transaction {
    const transaction = new Transaction(props);
    transaction._valuationStale = true;
    return transaction;
  }

  /**
   * Create an income transaction
   */
  static createIncome(
    id: string,
    userId: string,
    accountId: string,
    categoryId: string,
    amount: number,
    currency: string,
    date: Date,
    description?: string,
    isDebtRelated: boolean = false,
    debtId?: string,
    isInformational: boolean = false,
    settlementId?: string,
  ): Transaction {
    const transaction = Transaction.fresh({
      id,
      userId,
      accountId,
      categoryId,
      amount: Money.create(amount, currency),
      type: TransactionType.INCOME,
      description: description || null,
      date,
      isDebtRelated,
      isInformational,
      debtId: debtId ?? null,
      toAccountId: null,
      toAmount: null,
      paymentGroupId: null,
      settlementId: settlementId ?? null,
      usdValue: null,
      createdAt: new Date(),
    });

    transaction.addDomainEvent(
      new TransactionCreatedEvent(id, userId, accountId, amount, currency, 'income', isDebtRelated),
    );

    return transaction;
  }

  /**
   * Create an expense transaction
   */
  static createExpense(
    id: string,
    userId: string,
    accountId: string,
    categoryId: string,
    amount: number,
    currency: string,
    date: Date,
    description?: string,
    isDebtRelated: boolean = false,
    debtId?: string,
    isInformational: boolean = false,
    settlementId?: string,
  ): Transaction {
    const transaction = Transaction.fresh({
      id,
      userId,
      accountId,
      categoryId,
      amount: Money.create(amount, currency),
      type: TransactionType.EXPENSE,
      description: description || null,
      date,
      isDebtRelated,
      isInformational,
      debtId: debtId ?? null,
      toAccountId: null,
      toAmount: null,
      paymentGroupId: null,
      settlementId: settlementId ?? null,
      usdValue: null,
      createdAt: new Date(),
    });

    transaction.addDomainEvent(
      new TransactionCreatedEvent(
        id,
        userId,
        accountId,
        amount,
        currency,
        'expense',
        isDebtRelated,
      ),
    );

    return transaction;
  }

  /**
   * Create a transfer transaction
   */
  static createTransfer(
    id: string,
    userId: string,
    fromAccountId: string,
    toAccountId: string,
    categoryId: string,
    fromAmount: number,
    fromCurrency: string,
    toAmount: number,
    toCurrency: string,
    date: Date,
    description?: string,
  ): Transaction {
    const transaction = Transaction.fresh({
      id,
      userId,
      accountId: fromAccountId,
      categoryId,
      amount: Money.create(fromAmount, fromCurrency),
      type: TransactionType.TRANSFER,
      description: description || null,
      date,
      isDebtRelated: false,
      isInformational: false,
      debtId: null,
      toAccountId,
      toAmount: Money.create(toAmount, toCurrency),
      paymentGroupId: null,
      settlementId: null,
      usdValue: null,
      createdAt: new Date(),
    });

    transaction.addDomainEvent(
      new TransactionCreatedEvent(
        id,
        userId,
        fromAccountId,
        fromAmount,
        fromCurrency,
        'transfer',
        false,
        toAccountId,
        toAmount,
        toCurrency,
      ),
    );

    transaction.addDomainEvent(
      new TransferCompletedEvent(
        id,
        userId,
        fromAccountId,
        toAccountId,
        fromAmount,
        toAmount,
        fromCurrency,
        toCurrency,
      ),
    );

    return transaction;
  }

  /**
   * Начальная позиция: зачисление криптовалюты корректировкой. Стоимость, которую назвал
   * пользователь, и есть снимок; без неё операцию оценивают как любую новую.
   */
  static createOpeningPosition(
    id: string,
    userId: string,
    accountId: string,
    amount: number,
    currency: string,
    date: Date,
    usdValue: number | null,
    description?: string,
  ): Transaction {
    const transaction = Transaction.createAdjustment(
      id,
      userId,
      accountId,
      amount,
      currency,
      date,
      false,
      description,
      OPENING_POSITION_CATEGORY_ID,
    );
    if (usdValue !== null) transaction.revalue(usdValue);
    return transaction;
  }

  static createAdjustment(
    id: string,
    userId: string,
    accountId: string,
    amount: number,
    currency: string,
    date: Date,
    isNegative: boolean,
    description?: string,
    categoryId: string = 'balance_adjustment',
  ): Transaction {
    const transaction = Transaction.fresh({
      id,
      userId,
      accountId,
      categoryId,
      amount: Money.create(amount, currency),
      type: TransactionType.ADJUSTMENT,
      description: description || null,
      date,
      isDebtRelated: isNegative,
      isInformational: false,
      debtId: null,
      toAccountId: null,
      toAmount: null,
      paymentGroupId: null,
      settlementId: null,
      usdValue: null,
      createdAt: new Date(),
    });

    transaction.addDomainEvent(
      new TransactionCreatedEvent(
        id,
        userId,
        accountId,
        amount,
        currency,
        'adjustment',
        isNegative,
      ),
    );

    return transaction;
  }

  static reconstitute(props: TransactionProps): Transaction {
    // Defense-in-depth: only income/expense rows are allowed to carry the
    // informational flag. Transfers and adjustments move balances across one
    // or two accounts and must always be reversed on delete — letting them be
    // informational would let those balance moves silently leak.
    if (
      props.isInformational &&
      (props.type.value === 'transfer' || props.type.value === 'adjustment')
    ) {
      throw new Error(
        `Cannot reconstitute ${props.type.value} transaction with isInformational=true`,
      );
    }
    return new Transaction(props);
  }

  // Getters
  get userId(): string {
    return this._userId;
  }

  get accountId(): string {
    return this._accountId;
  }

  get categoryId(): string {
    return this._categoryId;
  }

  get amount(): Money {
    return this._amount;
  }

  get amountValue(): number {
    return this._amount.amount;
  }

  get currency(): string {
    return this._amount.currencyCode;
  }

  get type(): TransactionType {
    return this._type;
  }

  get typeValue(): string {
    return this._type.value;
  }

  get description(): string | null {
    return this._description;
  }

  get date(): Date {
    return this._date;
  }

  get isDebtRelated(): boolean {
    return this._isDebtRelated;
  }

  get isInformational(): boolean {
    return this._isInformational;
  }

  get debtId(): string | null {
    return this._debtId;
  }

  get toAccountId(): string | null {
    return this._toAccountId;
  }

  get toAmount(): Money | null {
    return this._toAmount;
  }

  get toAmountValue(): number | null {
    return this._toAmount?.amount ?? null;
  }

  get toCurrency(): string | null {
    return this._toAmount?.currencyCode ?? null;
  }

  get paymentGroupId(): string | null {
    return this._paymentGroupId;
  }

  get settlementId(): string | null {
    return this._settlementId;
  }

  get usdValue(): number | null {
    return this._usdValue;
  }

  /** Списание и, у перевода, зачисление. */
  get moneySides(): MoneySide[] {
    const sides: MoneySide[] = [{ amount: this._amount.amount, currency: this.currency }];
    if (this._toAmount) {
      sides.push({ amount: this._toAmount.amount, currency: this._toAmount.currencyCode });
    }
    return sides;
  }

  /**
   * Оценка нужна новой операции и операции, у которой поменялись суммы или валюты. Крипто-операция
   * без снимка (курса не было при записи) получает его при любой правке.
   */
  get needsRevaluation(): boolean {
    if (this._valuationStale) return true;
    return (
      this._usdValue === null && this.moneySides.some((side) => !isFiatCurrencyCode(side.currency))
    );
  }

  /** Записывает снимок стоимости в USD; `null` — оценить нечем или операция фиатная. */
  revalue(usdValue: number | null): void {
    this._usdValue = usdValue;
    this._valuationStale = false;
  }

  /**
   * Частью оплаты с двух счетов может быть только обычный доход или расход:
   * у долговых и информационных записей своя связка и своя логика баланса.
   */
  get canBePaymentGroupPart(): boolean {
    return (
      (this._type.isIncome() || this._type.isExpense()) &&
      !this._isInformational &&
      !this._isDebtRelated &&
      this._debtId === null
    );
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  // Behaviors
  update(data: {
    accountId?: string;
    categoryId?: string;
    amount?: number;
    currency?: string;
    type?: string;
    description?: string | null;
    date?: Date;
    isDebtRelated?: boolean;
    debtId?: string | null;
    toAccountId?: string | null;
    toAmount?: number | null;
    toCurrency?: string | null;
  }): void {
    const previousValues: Record<string, unknown> = {};
    const changes: Record<string, unknown> = {};

    if (data.accountId !== undefined && data.accountId !== this._accountId) {
      previousValues.accountId = this._accountId;
      this._accountId = data.accountId;
      changes.accountId = data.accountId;
    }

    if (data.categoryId !== undefined && data.categoryId !== this._categoryId) {
      previousValues.categoryId = this._categoryId;
      this._categoryId = data.categoryId;
      changes.categoryId = data.categoryId;
    }

    const sidesBefore = JSON.stringify(this.moneySides);

    if (data.amount !== undefined || data.currency !== undefined) {
      const newAmount = data.amount ?? this._amount.amount;
      const newCurrency = data.currency ?? this._amount.currencyCode;
      previousValues.amount = this._amount.amount;
      previousValues.currency = this._amount.currencyCode;
      this._amount = Money.create(newAmount, newCurrency);
      changes.amount = newAmount;
      changes.currency = newCurrency;
    }

    if (data.type !== undefined) {
      previousValues.type = this._type.value;
      this._type = TransactionType.create(data.type);
      changes.type = data.type;
    }

    if (data.description !== undefined) {
      previousValues.description = this._description;
      this._description = data.description;
      changes.description = data.description;
    }

    if (data.date !== undefined) {
      previousValues.date = this._date;
      this._date = data.date;
      changes.date = data.date;
    }

    if (data.isDebtRelated !== undefined) {
      previousValues.isDebtRelated = this._isDebtRelated;
      this._isDebtRelated = data.isDebtRelated;
      changes.isDebtRelated = data.isDebtRelated;
    }

    if (data.debtId !== undefined) {
      previousValues.debtId = this._debtId;
      this._debtId = data.debtId;
      changes.debtId = data.debtId;
    }

    if (data.toAccountId !== undefined) {
      previousValues.toAccountId = this._toAccountId;
      this._toAccountId = data.toAccountId;
      changes.toAccountId = data.toAccountId;
    }

    if (data.toAmount !== undefined || data.toCurrency !== undefined) {
      if (data.toAmount !== null && data.toCurrency !== null) {
        previousValues.toAmount = this._toAmount?.amount;
        previousValues.toCurrency = this._toAmount?.currencyCode;
        this._toAmount = Money.create(
          data.toAmount ?? this._toAmount?.amount ?? 0,
          data.toCurrency ?? this._toAmount?.currencyCode ?? this._amount.currencyCode,
        );
        changes.toAmount = this._toAmount.amount;
        changes.toCurrency = this._toAmount.currencyCode;
      } else {
        previousValues.toAmount = this._toAmount?.amount ?? null;
        previousValues.toCurrency = this._toAmount?.currencyCode ?? null;
        this._toAmount = null;
        changes.toAmount = null;
        changes.toCurrency = null;
      }
    }

    // Зачисление бывает только у перевода: сменив тип, строка теряет его.
    if (!this._type.isTransfer() && (this._toAccountId !== null || this._toAmount !== null)) {
      const previous = {
        toAccountId: this._toAccountId,
        toAmount: this._toAmount?.amount ?? null,
        toCurrency: this._toAmount?.currencyCode ?? null,
      };
      for (const [key, value] of Object.entries(previous)) {
        if (!(key in previousValues)) previousValues[key] = value;
        changes[key] = null;
      }
      this._toAccountId = null;
      this._toAmount = null;
    }

    if (JSON.stringify(this.moneySides) !== sidesBefore) {
      this._valuationStale = true;
    }

    if (this._paymentGroupId !== null && !this.canBePaymentGroupPart) {
      throw new Error(
        `Transaction ${this.id} is part of a payment group and must stay a regular income or expense`,
      );
    }

    if (Object.keys(changes).length > 0) {
      this.addDomainEvent(
        new TransactionUpdatedEvent(this.id, this._userId, changes, previousValues),
      );
    }
  }

  /**
   * Вторая часть операции, оплаченной с двух счетов: тот же тип, категория,
   * описание, дата и валюта, свои счёт и сумма. Обе части входят в группу.
   */
  createPaymentSibling(
    id: string,
    accountId: string,
    amount: number,
    paymentGroupId: string,
  ): Transaction {
    if (accountId === this._accountId) {
      throw new Error('Both parts of a payment must use different accounts');
    }
    this.joinPaymentGroup(paymentGroupId);

    const args = [
      id,
      this._userId,
      accountId,
      this._categoryId,
      amount,
      this.currency,
      this._date,
      this._description ?? undefined,
    ] as const;
    const sibling = this._type.isIncome()
      ? Transaction.createIncome(...args)
      : Transaction.createExpense(...args);
    sibling.joinPaymentGroup(paymentGroupId);
    return sibling;
  }

  joinPaymentGroup(paymentGroupId: string): void {
    if (!this.canBePaymentGroupPart) {
      throw new Error(`Transaction ${this.id} cannot be part of a payment group`);
    }
    this._paymentGroupId = paymentGroupId;
  }

  leavePaymentGroup(): void {
    this._paymentGroupId = null;
  }

  markDeleted(): void {
    this.addDomainEvent(
      new TransactionDeletedEvent(
        this.id,
        this._userId,
        this._accountId,
        this._amount.amount,
        this._amount.currencyCode,
        this._type.value as 'income' | 'expense' | 'transfer' | 'adjustment',
        this._isDebtRelated,
        this._toAccountId,
        this._toAmount?.amount ?? null,
        this._toAmount?.currencyCode ?? null,
      ),
    );
  }
}
