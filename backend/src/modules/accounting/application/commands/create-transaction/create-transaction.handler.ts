import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CreateTransactionCommand } from './create-transaction.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import { runInTransaction } from '../../../../../shared/infrastructure/run-in-transaction';
import { PostingService } from '../../posting';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import {
  INFORMATIONAL_ONLY_CATEGORY_IDS,
  FEE_CATEGORY_ID,
  FEE_DESCRIPTION,
} from '../../../domain/constants/default-categories';
import {
  AlreadyRecordedException,
  LinkedRecordsService,
  lockRecordKeys,
} from '../../../../debt/application/linked-records';
import { isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';

interface WrittenRecords {
  transaction: Transaction;
  paymentSibling: Transaction | null;
}

@CommandHandler(CreateTransactionCommand)
export class CreateTransactionHandler implements ICommandHandler<CreateTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    private readonly posting: PostingService,
    private readonly linkedRecords: LinkedRecordsService,
    private readonly dataSource: DataSource,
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

    const { transaction, paymentSibling } = await runInTransaction(
      this.dataSource,
      command.manager,
      (manager) => this.write(command, manager),
    );
    return toTransactionResponse(transaction, paymentSibling);
  }

  private async write(
    command: CreateTransactionCommand,
    manager: EntityManager,
  ): Promise<WrittenRecords> {
    const { id, userId, type, secondPart } = command;
    if (id) {
      // Повтор с тем же id ждёт здесь первую запись и находит её, а не пишет вторую.
      await lockRecordKeys(manager, [id]);
      const recorded = await this.findRecorded(id, userId, manager);
      if (recorded) return recorded;
    }

    const transaction =
      type === 'transfer' ? createTransfer(command) : createIncomeOrExpense(command, type);
    // Вторая часть — та же операция на другом счёте: общий paymentGroupId, свой счёт и сумма.
    const paymentSibling = secondPart
      ? transaction.createPaymentSibling(
          crypto.randomUUID(),
          secondPart.accountId,
          secondPart.amount,
          crypto.randomUUID(),
        )
      : null;

    const posting = this.posting.open(userId, manager);
    for (const record of [transaction, paymentSibling, createFee(command)]) {
      if (record) posting.add(record);
    }
    await posting.commit();
    return { transaction, paymentSibling };
  }

  private async findRecorded(
    id: string,
    userId: string,
    manager: EntityManager,
  ): Promise<WrittenRecords | null> {
    const transaction = await this.transactionRepository.findById(id, manager);
    if (transaction && transaction.userId !== userId) {
      throw new ConflictException('Transaction id is already taken');
    }
    const paymentSibling =
      transaction && (await this.transactionRepository.findPaymentSibling(transaction, manager));
    const debts = await this.linkedRecords.debtsUnder(id, transaction, userId, manager);
    if (debts.length > 0) {
      throw new AlreadyRecordedException(
        transaction && toTransactionResponse(transaction, paymentSibling),
        debts,
      );
    }
    return transaction && { transaction, paymentSibling };
  }
}

function createTransfer(command: CreateTransactionCommand): Transaction {
  const { accountId, toAccountId, amount, currency, toAmount } = command;
  if (!toAccountId) {
    throw new BadRequestException('toAccountId is required for transfers');
  }
  const toCurrency = command.toCurrency ?? currency;

  // Without an explicit toAmount a cross-currency transfer would silently
  // credit the destination 1:1 (100 USD -> 100 EUR).
  if (toCurrency !== currency && (toAmount === undefined || toAmount === null)) {
    throw new BadRequestException('toAmount is required for cross-currency transfers');
  }
  // Перевод на тот же счёт — только конвертация валюты.
  if (toAccountId === accountId && toCurrency === currency) {
    throw new BadRequestException('Cannot transfer to the same account in the same currency');
  }

  return Transaction.createTransfer(
    command.id ?? crypto.randomUUID(),
    command.userId,
    accountId,
    toAccountId,
    command.categoryId,
    amount,
    currency,
    toAmount ?? amount,
    toCurrency,
    command.date,
    command.description,
  );
}

function createIncomeOrExpense(
  command: CreateTransactionCommand,
  type: 'income' | 'expense',
): Transaction {
  const fields: Parameters<typeof Transaction.createIncome> = [
    command.id ?? crypto.randomUUID(),
    command.userId,
    command.accountId,
    command.categoryId,
    command.amount,
    command.currency,
    command.date,
    command.description,
    command.isDebtRelated,
    command.debtId,
    command.isInformational,
    command.settlementId,
  ];
  return type === 'income'
    ? Transaction.createIncome(...fields)
    : Transaction.createExpense(...fields);
}

/**
 * The fee is always a standalone `commission` expense on the same account,
 * currency and date. Deliberately not debt-related and without a debtId:
 * linked to a debt it would show up in that debt's payment timeline and
 * count as money repaid.
 */
function createFee(command: CreateTransactionCommand): Transaction | null {
  const { userId, accountId, feeAmount, currency, date } = command;
  if (!feeAmount || feeAmount <= 0) return null;
  return Transaction.createExpense(
    crypto.randomUUID(),
    userId,
    accountId,
    FEE_CATEGORY_ID,
    feeAmount,
    currency,
    date,
    FEE_DESCRIPTION,
  );
}
