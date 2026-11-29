import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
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
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import {
  INFORMATIONAL_ONLY_CATEGORY_IDS,
  FEE_CATEGORY_ID,
  FEE_DESCRIPTION,
} from '../../../domain/constants/default-categories';
import { isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';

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
      userId,
      accountId,
      categoryId,
      amount,
      currency,
      type,
      date,
      description,
      isDebtRelated,
      toAccountId,
      toAmount,
      toCurrency,
      debtId,
      feeAmount,
      manager: outerManager,
      isInformational,
      secondPart,
      settlementId,
    } = command;

    const transactionId = crypto.randomUUID();
    let transaction: Transaction;
    let paymentSibling: Transaction | null = null;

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

    // Get source account. Внутри чужой транзакции читаем её же менеджером:
    // иначе две записи, созданные одним вызовом на один счёт (нога отработки и
    // возврат, платёж и переплата), обе прочитают баланс до транзакции, и
    // второе сохранение затрёт первое — счёт уедет на сумму одной из них.
    const account = await this.loadOwnedAccount(accountId, userId, outerManager);

    if (type === 'transfer') {
      if (!toAccountId) {
        throw new BadRequestException('toAccountId is required for transfers');
      }

      const effectiveToCurrency = toCurrency ?? currency;

      // Without an explicit toAmount a cross-currency transfer would silently
      // credit the destination 1:1 (100 USD -> 100 EUR).
      if (effectiveToCurrency !== currency && (toAmount === undefined || toAmount === null)) {
        throw new BadRequestException('toAmount is required for cross-currency transfers');
      }

      // Intra-account transfer = currency conversion inside one multi-currency
      // account. Both sides MUST share one aggregate instance: loading the
      // account twice would make the second save overwrite the first one's
      // balance change.
      const isIntraAccount = toAccountId === accountId;
      if (isIntraAccount && effectiveToCurrency === currency) {
        throw new BadRequestException('Cannot transfer to the same account in the same currency');
      }

      const toAccount = isIntraAccount
        ? account
        : await this.accountRepository.findByIdWithBalances(toAccountId, outerManager);
      if (!toAccount) {
        throw new NotFoundException('Destination account not found');
      }
      if (toAccount.userId !== userId) {
        throw new ForbiddenException('Destination account does not belong to user');
      }

      // Use domain service for transfer
      transaction = TransferDomainService.executeTransfer({
        id: transactionId,
        userId,
        fromAccount: account,
        toAccount,
        categoryId,
        fromAmount: amount,
        fromCurrency: currency,
        toAmount: toAmount ?? amount,
        toCurrency: toCurrency ?? currency,
        date,
        description,
      });

      // Create commission expense if fee specified
      const feeTransaction =
        feeAmount && feeAmount > 0
          ? this.createFeeTransaction(userId, account, feeAmount, currency, date)
          : null;

      this.usdValuation.stamp(transaction);
      this.usdValuation.stamp(feeTransaction);

      const persistTransfer = async (manager: EntityManager) => {
        await this.accountRepository.save(account, manager);
        if (toAccount !== account) {
          await this.accountRepository.save(toAccount, manager);
        }
        await this.transactionRepository.save(transaction, manager);
        if (feeTransaction) {
          await this.transactionRepository.save(feeTransaction, manager);
        }
      };

      await runInTransaction(this.dataSource, outerManager, persistTransfer);

      // Publish events after commit
      await this.eventPublisher.publishEvents(account);
      if (toAccount !== account) {
        await this.eventPublisher.publishEvents(toAccount);
      }
      await this.eventPublisher.publishEvents(transaction);
      if (feeTransaction) {
        await this.eventPublisher.publishEvents(feeTransaction);
      }

      return toTransactionResponse(transaction);
    } else {
      // Create income or expense transaction
      if (type === 'income') {
        transaction = Transaction.createIncome(
          transactionId,
          userId,
          accountId,
          categoryId,
          amount,
          currency,
          date,
          description,
          isDebtRelated,
          debtId,
          isInformational,
          settlementId,
        );
        if (!isInformational) {
          account.credit(amount, currency);
        }
      } else {
        transaction = Transaction.createExpense(
          transactionId,
          userId,
          accountId,
          categoryId,
          amount,
          currency,
          date,
          description,
          isDebtRelated,
          debtId,
          isInformational,
          settlementId,
        );
        if (!isInformational) {
          account.debit(amount, currency);
        }
      }

      // Вторая часть — та же операция на другом счёте: общий paymentGroupId,
      // свой счёт и сумма, свой эффект на баланс.
      let secondAccount: Account | null = null;
      if (secondPart) {
        secondAccount = await this.loadOwnedAccount(secondPart.accountId, userId, outerManager);
        paymentSibling = transaction.createPaymentSibling(
          crypto.randomUUID(),
          secondPart.accountId,
          secondPart.amount,
          crypto.randomUUID(),
        );
        if (type === 'income') {
          secondAccount.credit(secondPart.amount, currency);
        } else {
          secondAccount.debit(secondPart.amount, currency);
        }
      }

      // Same commission rule as transfers: money paid to move money is its own
      // expense, not part of the amount the user typed in.
      const feeTransaction =
        feeAmount && feeAmount > 0
          ? this.createFeeTransaction(userId, account, feeAmount, currency, date)
          : null;

      for (const record of [transaction, paymentSibling, feeTransaction]) {
        this.usdValuation.stamp(record);
      }

      const persist = async (manager: EntityManager) => {
        if (!isInformational) {
          await this.accountRepository.save(account, manager);
        }
        if (secondAccount) {
          await this.accountRepository.save(secondAccount, manager);
        }
        await this.transactionRepository.save(transaction, manager);
        if (paymentSibling) {
          await this.transactionRepository.save(paymentSibling, manager);
        }
        if (feeTransaction) {
          await this.transactionRepository.save(feeTransaction, manager);
        }
      };

      await runInTransaction(this.dataSource, outerManager, persist);

      // Publish events after commit
      if (!isInformational) {
        await this.eventPublisher.publishEvents(account);
      }
      if (secondAccount) {
        await this.eventPublisher.publishEvents(secondAccount);
      }
      await this.eventPublisher.publishEvents(transaction);
      if (paymentSibling) {
        await this.eventPublisher.publishEvents(paymentSibling);
      }
      if (feeTransaction) {
        await this.eventPublisher.publishEvents(feeTransaction);
      }
    }

    return toTransactionResponse(transaction, paymentSibling);
  }

  private async loadOwnedAccount(
    accountId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<Account> {
    const account = await this.accountRepository.findByIdWithBalances(accountId, manager);
    if (!account) {
      throw new NotFoundException('Account not found');
    }
    if (account.userId !== userId) {
      throw new ForbiddenException('Account does not belong to user');
    }
    return account;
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
    feeAmount: number,
    currency: string,
    date: Date,
  ): Transaction {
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
