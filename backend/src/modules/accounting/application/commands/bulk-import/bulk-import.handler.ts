import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { BulkImportCommand } from './bulk-import.command';
import { Transaction } from '../../../domain/aggregates/transaction';
import { Category } from '../../../domain/aggregates/category';
import { Account } from '../../../domain/aggregates/account';
import {
  IAccountRepository,
  ACCOUNT_REPOSITORY,
} from '../../../domain/repositories/account.repository.interface';
import {
  ICategoryRepository,
  CATEGORY_REPOSITORY,
} from '../../../domain/repositories/category.repository.interface';
import { PostingService } from '../../posting';

/** Имена из файла сверяются без регистра и крайних пробелов. */
const nameKey = (name: string) => name.trim().toLowerCase();

@CommandHandler(BulkImportCommand)
export class BulkImportHandler implements ICommandHandler<BulkImportCommand> {
  constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    @Inject(CATEGORY_REPOSITORY)
    private readonly categoryRepository: ICategoryRepository,
    private readonly posting: PostingService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: BulkImportCommand) {
    const categories = await this.categoryRepository.findByUserId(command.userId);
    const accounts = await this.accountRepository.findAllWithBalances(command.userId);

    const { newCategories, newAccounts } = await this.dataSource.transaction((manager) =>
      this.importRows(command, categories, accounts, manager),
    );

    return {
      importedCount: command.transactions.length,
      categoriesCreated: newCategories.map((category) => category.name),
      accountsCreated: newAccounts.map((account) => account.name),
    };
  }

  private async importRows(
    { userId, transactions: rows }: BulkImportCommand,
    existingCategories: Category[],
    existingAccounts: Account[],
    manager: EntityManager,
  ) {
    const categories = new Map(existingCategories.map((c) => [nameKey(c.name), c]));
    const accounts = new Map(existingAccounts.map((a) => [nameKey(a.name), a]));
    const newCategories: Category[] = [];
    const newAccounts: Account[] = [];
    const posting = this.posting.open(userId, manager);

    for (const row of rows) {
      const isExpense = row.amount < 0;

      let category = categories.get(nameKey(row.categoryName));
      if (!category) {
        category = Category.create(
          crypto.randomUUID(),
          userId,
          row.categoryName.trim(),
          'help_outline',
          '#94A3B8',
          isExpense ? 'expense' : 'income',
          999,
        );
        categories.set(nameKey(row.categoryName), category);
        newCategories.push(category);
      }

      let account = accounts.get(nameKey(row.accountName));
      if (!account) {
        account = Account.create(
          crypto.randomUUID(),
          userId,
          row.accountName.trim(),
          'wallet',
          '#3B82F6',
          'cash',
          999,
          [{ currency: row.currency, balance: 0 }],
        );
        accounts.set(nameKey(row.accountName), account);
        newAccounts.push(account);
        posting.openAccount(account);
      }

      const fields: Parameters<typeof Transaction.createIncome> = [
        crypto.randomUUID(),
        userId,
        account.id,
        category.id,
        Math.abs(row.amount),
        row.currency,
        new Date(row.date),
        row.note ?? undefined,
      ];
      posting.add(
        isExpense ? Transaction.createExpense(...fields) : Transaction.createIncome(...fields),
      );
    }

    if (newCategories.length > 0) {
      await this.categoryRepository.saveMany(newCategories, manager);
    }
    await posting.commit();

    return { newCategories, newAccounts };
  }
}
