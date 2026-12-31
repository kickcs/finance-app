import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CreateTransactionCommand } from './create-transaction.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import { Account } from '../../../domain/aggregates/account';
import { TransferDomainService } from '../../../domain/services';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import { DomainEventPublisher } from '../../../../../shared';
import { runInTransaction } from '../../../../../shared/infrastructure/run-in-transaction';
import { AccountUnitOfWork } from '../../helpers/account-unit-of-work';
import { assertAccountOwnership } from '../../helpers/assert-account-ownership';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import {
  INFORMATIONAL_ONLY_CATEGORY_IDS,
  FEE_CATEGORY_ID,
  FEE_DESCRIPTION,
} from '../../../domain/constants/default-categories';
import { isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';

interface WrittenRecords {
  transaction: Transaction;
  paymentSibling: Transaction | null;
  feeTransaction: Transaction | null;
  changedAccounts: Account[];
}

@CommandHandler(CreateTransactionCommand)
export class CreateTransactionHandler implements ICommandHandler<CreateTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly dataSource: DataSource,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(command: CreateTransactionCommand) {
    const {
      accountId,
      categoryId,
      currency,
      type,
      isDebtRelated,
      toCurrency,
      debtId,
      feeAmount,
      isInformational,
      secondPart,
    } = command;

    // Cross-field guard: the informational flag is reserved for marker categories
    // (прощение, взаимозачёт), and those categories must be informational.
    // Transfers can never be informational (Transaction.createTransfer hardcodes
    // false anyway, but reject early so the contract is enforced at the API
    // boundary too).
    const isMarkerCategory = INFORMATIONAL_ONLY_CATEGORY_IDS.includes(categoryId);
    if (isInformational) {
      if (type === 'transfer') {
        throw new BadRequestException('Transfers cannot be informational');
      }
      if (!isMarkerCategory) {
        throw new BadRequestException(
          `Informational transactions are only allowed for categories ${INFORMATIONAL_ONLY_CATEGORY_IDS.map((id) => `"${id}"`).join(', ')}`,
        );
      }
    } else if (isMarkerCategory) {
      throw new BadRequestException(
        `Category "${categoryId}" can only be used with isInformational=true`,
      );
    }

    // A fee only makes sense when money leaves the account: transfers and
    // expenses (e.g. the bank charge on top of money lent out). Income never
    // pays a fee here, and informational rows touch no balance at all.
    if (feeAmount && feeAmount > 0) {
      if (type === 'income') {
        throw new BadRequestException('Fee is not supported for income transactions');
      }
      if (isInformational) {
        throw new BadRequestException('Informational transactions cannot have a fee');
      }
      // Комиссия сети — разница списания и зачисления, комиссия биржи уже в полученной сумме:
      // отдельный расход в криптовалюте стал бы выбытием и попал бы в траты.
      if (
        type === 'transfer' &&
        (!isFiatCurrencyCode(currency) || !isFiatCurrencyCode(toCurrency ?? currency))
      ) {
        throw new BadRequestException(
          'У перевода с криптовалютой нет отдельной комиссии: укажите сумму зачисления',
        );
      }
    }

    if (secondPart) {
      if (type !== 'income' && type !== 'expense') {
        throw new BadRequestException('Second part is only supported for income and expense');
      }
      if (isInformational || isDebtRelated || debtId) {
        throw new BadRequestException(
          'Second part is not supported for debt-related or informational transactions',
        );
      }
      if (feeAmount) {
        throw new BadRequestException('Second part cannot be combined with a fee');
      }
      if (secondPart.accountId === accountId) {
        throw new BadRequestException('Second part must use a different account');
      }
    }

    const { transaction, paymentSibling, feeTransaction, changedAccounts } = await runInTransaction(
      this.dataSource,
      command.manager,
      (manager) => this.write(command, manager),
    );

    // Publish events after commit
    for (const account of changedAccounts) {
      await this.eventPublisher.publishEvents(account);
    }
    for (const record of [transaction, paymentSibling, feeTransaction]) {
      if (record) {
        await this.eventPublisher.publishEvents(record);
      }
    }

    return toTransactionResponse(transaction, paymentSibling);
  }

  private async write(
    command: CreateTransactionCommand,
    manager: EntityManager,
  ): Promise<WrittenRecords> {
    const { userId, type, accountId, toAccountId, secondPart, isInformational } = command;
    const accounts = new AccountUnitOfWork(this.accountRepository, manager, userId);
    // Замок держится до конца транзакции, в том числе чужой: две записи одного вызова на один
    // счёт (платёж и переплата) видят остаток друг друга, а параллельный запрос ждёт.
    if (!isInformational) {
      const otherAccountId = type === 'transfer' ? toAccountId : secondPart?.accountId;
      await accounts.lock([accountId, otherAccountId]);
    }
    const recorded = await this.findRecorded(command, manager);
    if (recorded) return recorded;

    return type === 'transfer'
      ? this.writeTransfer(command, accounts, manager)
      : this.writeIncomeOrExpense(command, type, accounts, manager);
  }

  private async writeTransfer(
    command: CreateTransactionCommand,
    accounts: AccountUnitOfWork,
    manager: EntityManager,
  ): Promise<WrittenRecords> {
    const { userId, accountId, toAccountId, amount, currency, toAmount, date, feeAmount } = command;
    if (!toAccountId) {
      throw new BadRequestException('toAccountId is required for transfers');
    }

    const toCurrency = command.toCurrency ?? currency;

    // Without an explicit toAmount a cross-currency transfer would silently
    // credit the destination 1:1 (100 USD -> 100 EUR).
    if (toCurrency !== currency && (toAmount === undefined || toAmount === null)) {
      throw new BadRequestException('toAmount is required for cross-currency transfers');
    }
    if (toAccountId === accountId && toCurrency === currency) {
      throw new BadRequestException('Cannot transfer to the same account in the same currency');
    }

    // Intra-account transfer = currency conversion inside one multi-currency
    // account: the unit of work hands out the same instance for both sides.
    const fromAccount = await accounts.getForChange(accountId);
    const toAccount = await accounts.getForChange(toAccountId);

    const transaction = TransferDomainService.executeTransfer({
      id: command.id ?? crypto.randomUUID(),
      userId,
      fromAccount,
      toAccount,
      categoryId: command.categoryId,
      fromAmount: amount,
      fromCurrency: currency,
      toAmount: toAmount ?? amount,
      toCurrency,
      date,
      description: command.description,
    });
    const feeTransaction = this.createFeeTransaction(
      userId,
      fromAccount,
      feeAmount,
      currency,
      date,
    );

    const changedAccounts = await accounts.saveChanged();
    await this.saveRecords([transaction, feeTransaction], manager);
    return { transaction, paymentSibling: null, feeTransaction, changedAccounts };
  }

  private async writeIncomeOrExpense(
    command: CreateTransactionCommand,
    type: 'income' | 'expense',
    accounts: AccountUnitOfWork,
    manager: EntityManager,
  ): Promise<WrittenRecords> {
    const { userId, accountId, amount, currency, date, secondPart } = command;
    const fields: Parameters<typeof Transaction.createIncome> = [
      command.id ?? crypto.randomUUID(),
      userId,
      accountId,
      command.categoryId,
      amount,
      currency,
      date,
      command.description,
      command.isDebtRelated,
      command.debtId,
      command.isInformational,
      command.settlementId,
    ];
    const transaction =
      type === 'income'
        ? Transaction.createIncome(...fields)
        : Transaction.createExpense(...fields);

    if (command.isInformational) {
      // Остаток не двигается, поэтому счёт не запирается: нужна только проверка владельца.
      await assertAccountOwnership(this.accountRepository, accountId, userId, manager);
      await this.saveRecords([transaction], manager);
      return { transaction, paymentSibling: null, feeTransaction: null, changedAccounts: [] };
    }

    const account = await accounts.getForChange(accountId);
    const direction = type === 'income' ? 1 : -1;
    account.applyDelta(direction * amount, currency);

    // Вторая часть — та же операция на другом счёте: общий paymentGroupId,
    // свой счёт и сумма, свой эффект на баланс.
    let paymentSibling: Transaction | null = null;
    if (secondPart) {
      const secondAccount = await accounts.getForChange(secondPart.accountId);
      paymentSibling = transaction.createPaymentSibling(
        crypto.randomUUID(),
        secondPart.accountId,
        secondPart.amount,
        crypto.randomUUID(),
      );
      secondAccount.applyDelta(direction * secondPart.amount, currency);
    }

    // Same commission rule as transfers: money paid to move money is its own
    // expense, not part of the amount the user typed in.
    const feeTransaction = this.createFeeTransaction(
      userId,
      account,
      command.feeAmount,
      currency,
      date,
    );

    const changedAccounts = await accounts.saveChanged();
    await this.saveRecords([transaction, paymentSibling, feeTransaction], manager);
    return { transaction, paymentSibling, feeTransaction, changedAccounts };
  }

  private async findRecorded(
    { id, userId }: CreateTransactionCommand,
    manager: EntityManager,
  ): Promise<WrittenRecords | null> {
    if (!id) return null;
    const transaction = await this.transactionRepository.findById(id, manager);
    if (!transaction) return null;
    if (transaction.userId !== userId) {
      throw new ConflictException('Transaction id is already taken');
    }
    const paymentSibling = await this.transactionRepository.findPaymentSibling(
      transaction,
      manager,
    );
    return { transaction, paymentSibling, feeTransaction: null, changedAccounts: [] };
  }

  private async saveRecords(
    records: (Transaction | null)[],
    manager: EntityManager,
  ): Promise<void> {
    for (const record of records) {
      if (!record) continue;
      this.usdValuation.stamp(record);
      await this.transactionRepository.save(record, manager);
    }
  }

  /**
   * The fee is always a standalone `commission` expense on the same account,
   * currency and date. Deliberately not debt-related and without a debtId:
   * linked to a debt it would show up in that debt's payment timeline and
   * count as money repaid.
   */
  private createFeeTransaction(
    userId: string,
    account: Account,
    feeAmount: number | undefined,
    currency: string,
    date: Date,
  ): Transaction | null {
    if (!feeAmount || feeAmount <= 0) return null;
    const feeTransaction = Transaction.createExpense(
      crypto.randomUUID(),
      userId,
      account.id,
      FEE_CATEGORY_ID,
      feeAmount,
      currency,
      date,
      FEE_DESCRIPTION,
      false,
      undefined,
    );
    account.debit(feeAmount, currency);
    return feeTransaction;
  }
}
