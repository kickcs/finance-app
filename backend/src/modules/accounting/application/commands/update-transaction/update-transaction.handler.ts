import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { UpdateTransactionCommand } from './update-transaction.command';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../../domain/repositories/transaction.repository.interface';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import { IDebtRepository, DEBT_REPOSITORY } from '../../../../debt/domain/repositories';
import { DomainEventPublisher } from '../../../../../shared';
import { toTransactionResponse } from '../../helpers/to-transaction-response';
import { AccountUnitOfWork } from '../../helpers/account-unit-of-work';
import { lockTransactionWithSibling } from '../../helpers/lock-transaction';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  ALL_DEBT_CATEGORY_IDS,
  isServiceCategoryId,
} from '../../../domain/constants/default-categories';
import { BalanceCalculationService } from '../../../domain/services/balance-calculation.service';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';

const SETTLEMENT_RECORD_LOCKED =
  'Запись расчёта по долгу меняется со стороны долга: отмените расчёт и проведите заново';

/**
 * Правка записи расчёта не должна менять деньги, тип и привязку к долгу: остаток
 * долга считается по этим записям. «Меняет» — значение пришло и отличается от сохранённого.
 */
function changesSettlementMoney(
  transaction: Transaction,
  data: UpdateTransactionCommand['data'],
): boolean {
  const differs = <T>(next: T | undefined, current: T) => next !== undefined && next !== current;
  const nextCategory = data.categoryId;
  const movesCategory =
    nextCategory !== undefined &&
    nextCategory !== transaction.categoryId &&
    (ALL_DEBT_CATEGORY_IDS.includes(transaction.categoryId) ||
      ALL_DEBT_CATEGORY_IDS.includes(nextCategory));
  return (
    movesCategory ||
    differs(data.amount, transaction.amountValue) ||
    differs(data.currency, transaction.currency) ||
    differs(data.type, transaction.typeValue) ||
    differs(data.debtId, transaction.debtId) ||
    differs(data.isDebtRelated, transaction.isDebtRelated) ||
    // `null` убирает вторую часть, а у записи расчёта её не бывает — убирать нечего.
    !!data.secondPart
  );
}

/** Перевод, ставший расходом или доходом, требует обычной категории, а не служебной. */
function convertsTransferWithoutRegularCategory(
  transaction: Transaction,
  data: UpdateTransactionCommand['data'],
): boolean {
  return (
    transaction.type.isTransfer() &&
    data.type !== undefined &&
    data.type !== 'transfer' &&
    (!data.categoryId || isServiceCategoryId(data.categoryId))
  );
}

@CommandHandler(UpdateTransactionCommand)
export class UpdateTransactionHandler implements ICommandHandler<UpdateTransactionCommand> {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    @Inject(DEBT_REPOSITORY)
    private readonly debtRepository: IDebtRepository,
    private readonly eventPublisher: DomainEventPublisher,
    private readonly dataSource: DataSource,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute(command: UpdateTransactionCommand) {
    const found = await this.transactionRepository.findById(command.id);

    if (!found) {
      throw new NotFoundException('Transaction not found');
    }

    if (found.userId !== command.userId) {
      throw new ForbiddenException('Transaction does not belong to user');
    }

    const { transaction, keptSibling, removedSibling, changedAccounts } =
      await this.dataSource.transaction((manager) => this.updateLocked(command, found, manager));

    // Publish events AFTER the DB transaction commits
    for (const account of changedAccounts) {
      await this.eventPublisher.publishEvents(account);
    }
    await this.eventPublisher.publishEvents(transaction);
    for (const part of [keptSibling, removedSibling]) {
      if (part) {
        await this.eventPublisher.publishEvents(part);
      }
    }

    return toTransactionResponse(transaction, keptSibling);
  }

  private async updateLocked(
    command: UpdateTransactionCommand,
    found: Transaction,
    manager: EntityManager,
  ) {
    const { transaction, sibling } = await lockTransactionWithSibling(
      this.transactionRepository,
      found,
      manager,
    );

    if (transaction.settlementId && changesSettlementMoney(transaction, command.data)) {
      throw new BadRequestException(SETTLEMENT_RECORD_LOCKED);
    }

    // Informational transactions (e.g. debt forgiveness records) never touched account
    // balances on creation, so any balance-affecting edit here would push the account
    // by a phantom delta. Lock them to immutable.
    if (transaction.isInformational) {
      throw new BadRequestException('Informational transactions cannot be edited');
    }

    if (convertsTransferWithoutRegularCategory(transaction, command.data)) {
      throw new BadRequestException('Выберите категорию операции');
    }

    const { secondPart, ...data } = command.data;
    const date = data.date ? new Date(data.date) : undefined;

    // Store old values for balance recalculation
    const oldAccountId = transaction.accountId;
    const oldAmount = transaction.amountValue;
    const oldCurrency = transaction.currency;
    const oldType = transaction.typeValue;
    const oldToAccountId = transaction.toAccountId;
    const oldToAmount = transaction.toAmountValue;
    const oldToCurrency = transaction.toCurrency;
    const oldIsDebtRelated = transaction.isDebtRelated;

    // Determine new values (or keep old if not changed)
    const newAccountId = data.accountId ?? oldAccountId;
    const newAmount = data.amount ?? oldAmount;
    const newCurrency = data.currency ?? oldCurrency;
    const newType = data.type ?? oldType;
    const newToAccountId = data.toAccountId !== undefined ? data.toAccountId : oldToAccountId;
    const newToAmount = data.toAmount !== undefined ? data.toAmount : oldToAmount;
    const newToCurrency = data.toCurrency !== undefined ? data.toCurrency : oldToCurrency;
    const newIsDebtRelated = data.isDebtRelated ?? oldIsDebtRelated;

    // Check if any balance-affecting field changed
    const balanceChanged =
      oldAccountId !== newAccountId ||
      oldAmount !== newAmount ||
      oldCurrency !== newCurrency ||
      oldType !== newType ||
      oldToAccountId !== newToAccountId ||
      oldToAmount !== newToAmount ||
      oldToCurrency !== newToCurrency ||
      // У корректировки признак задаёт знак поправки.
      (newType === 'adjustment' && oldIsDebtRelated !== newIsDebtRelated);

    // Вторая часть оплаты есть после правки: её задали или не тронули существующую.
    const keepsSecondPart = secondPart !== null && (secondPart !== undefined || sibling !== null);

    if (keepsSecondPart) {
      if (newType !== 'income' && newType !== 'expense') {
        throw new BadRequestException(
          'A transaction paid from two accounts must stay income or expense',
        );
      }
      const newDebtId = data.debtId !== undefined ? data.debtId : transaction.debtId;
      if (newIsDebtRelated || newDebtId) {
        throw new BadRequestException('Debt-related transactions cannot be paid from two accounts');
      }
      if ((secondPart?.accountId ?? sibling?.accountId) === newAccountId) {
        throw new BadRequestException('Both parts of a payment must use different accounts');
      }
    } else {
      // Пару убирают, либо она уже пропала вместе со своим счётом.
      transaction.leavePaymentGroup();
    }

    // Update the transaction data
    transaction.update({ ...data, date });

    const removedSibling = keepsSecondPart ? null : sibling;
    removedSibling?.markDeleted();

    let keptSibling: Transaction | null = null;
    let siblingOldEffect: NonTransferEffect | null = null;
    if (keepsSecondPart && sibling) {
      siblingOldEffect = toEffect(sibling);
      sibling.update({
        accountId: secondPart?.accountId,
        amount: secondPart?.amount,
        currency: data.currency,
        type: data.type,
        categoryId: data.categoryId,
        description: data.description,
        date,
      });
      keptSibling = sibling;
    } else if (keepsSecondPart && secondPart) {
      keptSibling = transaction.createPaymentSibling(
        crypto.randomUUID(),
        secondPart.accountId,
        secondPart.amount,
        crypto.randomUUID(),
      );
    }

    this.usdValuation.stamp(transaction);
    this.usdValuation.stamp(keptSibling);

    const accounts = new AccountUnitOfWork(this.accountRepository, manager, command.userId);
    await accounts.lock([
      oldAccountId,
      newAccountId,
      oldToAccountId,
      newToAccountId,
      siblingOldEffect?.accountId,
      keptSibling?.accountId,
      removedSibling?.accountId,
    ]);
    if (balanceChanged) {
      if (oldType !== 'transfer' && newType !== 'transfer') {
        await this.reverseNonTransfer(accounts, {
          accountId: oldAccountId,
          amount: oldAmount,
          currency: oldCurrency,
          type: oldType,
          isDebtRelated: oldIsDebtRelated,
        });
        await this.applyNonTransfer(accounts, {
          accountId: newAccountId,
          amount: newAmount,
          currency: newCurrency,
          type: newType,
          isDebtRelated: newIsDebtRelated,
        });
      } else if (oldType === 'transfer' && newType === 'transfer') {
        await this.handleTransferBalanceUpdate(
          accounts,
          oldAccountId,
          newAccountId,
          oldAmount,
          newAmount,
          oldCurrency,
          newCurrency,
          oldToAccountId,
          newToAccountId,
          oldToAmount,
          newToAmount,
          oldToCurrency,
          newToCurrency,
        );
      } else if (oldType === 'transfer' && newType !== 'transfer') {
        await this.reverseTransfer(
          accounts,
          oldAccountId,
          oldAmount,
          oldCurrency,
          oldToAccountId!,
          oldToAmount!,
          oldToCurrency!,
        );
        await this.applyNonTransfer(accounts, {
          accountId: newAccountId,
          amount: newAmount,
          currency: newCurrency,
          type: newType,
          isDebtRelated: newIsDebtRelated,
        });
      } else {
        await this.reverseNonTransfer(accounts, {
          accountId: oldAccountId,
          amount: oldAmount,
          currency: oldCurrency,
          type: oldType,
          isDebtRelated: oldIsDebtRelated,
        });
        await this.applyTransfer(
          accounts,
          newAccountId,
          newAmount,
          newCurrency,
          newToAccountId!,
          newToAmount!,
          newToCurrency!,
        );
      }
    }

    if (removedSibling) {
      await this.reverseNonTransfer(accounts, toEffect(removedSibling));
    }
    if (keptSibling) {
      const newEffect = toEffect(keptSibling);
      if (!siblingOldEffect || !isSameEffect(siblingOldEffect, newEffect)) {
        if (siblingOldEffect) {
          await this.reverseNonTransfer(accounts, siblingOldEffect);
        }
        await this.applyNonTransfer(accounts, newEffect);
      }
    }

    // Sequential writes: a transactional EntityManager runs on a single
    // connection, parallel queries on it are not safe.
    const changedAccounts = await accounts.saveChanged();
    await this.transactionRepository.save(transaction, manager);
    if (keptSibling) {
      await this.transactionRepository.save(keptSibling, manager);
    }
    if (removedSibling) {
      // Разделение с людьми могло висеть на удаляемой части — операция та же, долги остаются при ней.
      await this.debtRepository.relinkSourceTransaction(removedSibling.id, transaction.id, manager);
      await this.transactionRepository.delete(removedSibling.id, manager);
    }

    return { transaction, keptSibling, removedSibling, changedAccounts };
  }

  private async handleTransferBalanceUpdate(
    accounts: AccountUnitOfWork,
    oldFromAccountId: string,
    newFromAccountId: string,
    oldFromAmount: number,
    newFromAmount: number,
    oldFromCurrency: string,
    newFromCurrency: string,
    oldToAccountId: string | null,
    newToAccountId: string | null,
    oldToAmount: number | null,
    newToAmount: number | null,
    oldToCurrency: string | null,
    newToCurrency: string | null,
  ): Promise<void> {
    // Reverse old transfer
    if (oldToAccountId && oldToAmount !== null && oldToCurrency) {
      await this.reverseTransfer(
        accounts,
        oldFromAccountId,
        oldFromAmount,
        oldFromCurrency,
        oldToAccountId,
        oldToAmount,
        oldToCurrency,
      );
    }

    // Apply new transfer
    if (newToAccountId && newToAmount !== null && newToCurrency) {
      await this.applyTransfer(
        accounts,
        newFromAccountId,
        newFromAmount,
        newFromCurrency,
        newToAccountId,
        newToAmount,
        newToCurrency,
      );
    }
  }

  private async reverseNonTransfer(
    accounts: AccountUnitOfWork,
    effect: NonTransferEffect,
  ): Promise<void> {
    await this.moveNonTransfer(accounts, effect, -1);
  }

  private async applyNonTransfer(
    accounts: AccountUnitOfWork,
    effect: NonTransferEffect,
  ): Promise<void> {
    await this.moveNonTransfer(accounts, effect, 1);
  }

  /** `sign` 1 — провести влияние на счёт, −1 — развернуть. */
  private async moveNonTransfer(
    accounts: AccountUnitOfWork,
    effect: NonTransferEffect,
    sign: 1 | -1,
  ): Promise<void> {
    const account = await accounts.getForChange(effect.accountId);
    const direction = BalanceCalculationService.nonTransferDirection(
      effect.type,
      effect.isDebtRelated,
    );
    account.applyDelta(direction * sign * effect.amount, effect.currency);
  }

  private async reverseTransfer(
    accounts: AccountUnitOfWork,
    fromAccountId: string,
    fromAmount: number,
    fromCurrency: string,
    toAccountId: string,
    toAmount: number,
    toCurrency: string,
  ): Promise<void> {
    const fromAccount = await accounts.getForChange(fromAccountId);
    const toAccount = await accounts.getForChange(toAccountId);

    // Reverse debit from source (credit it back)
    fromAccount.credit(fromAmount, fromCurrency);

    // Reverse credit to destination (debit it back)
    toAccount.debit(toAmount, toCurrency);
  }

  private async applyTransfer(
    accounts: AccountUnitOfWork,
    fromAccountId: string,
    fromAmount: number,
    fromCurrency: string,
    toAccountId: string,
    toAmount: number,
    toCurrency: string,
  ): Promise<void> {
    const fromAccount = await accounts.getForChange(fromAccountId);
    const toAccount = await accounts.getForChange(toAccountId);

    // Debit source account
    fromAccount.debit(fromAmount, fromCurrency);

    // Credit destination account
    toAccount.credit(toAmount, toCurrency);
  }
}

interface NonTransferEffect {
  accountId: string;
  amount: number;
  currency: string;
  type: string;
  isDebtRelated: boolean;
}

function toEffect(transaction: Transaction): NonTransferEffect {
  return {
    accountId: transaction.accountId,
    amount: transaction.amountValue,
    currency: transaction.currency,
    type: transaction.typeValue,
    isDebtRelated: transaction.isDebtRelated,
  };
}

function isSameEffect(a: NonTransferEffect, b: NonTransferEffect): boolean {
  return (
    a.accountId === b.accountId &&
    a.amount === b.amount &&
    a.currency === b.currency &&
    a.type === b.type &&
    a.isDebtRelated === b.isDebtRelated
  );
}
