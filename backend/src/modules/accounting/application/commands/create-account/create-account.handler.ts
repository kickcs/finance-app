import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';
import { CreateAccountCommand, type BalanceInput } from './create-account.command';
import { Account } from '../../../domain/aggregates/account';
import { Transaction } from '../../../domain/aggregates/transaction';
import { isFiatCurrencyCode, roundToCurrency } from '../../../../../shared/domain/value-objects';
import { PostingService } from '../../posting';
import { toAccountResponse } from '../../shared/account-response.helper';

@CommandHandler(CreateAccountCommand)
export class CreateAccountHandler implements ICommandHandler<CreateAccountCommand> {
  constructor(
    private readonly posting: PostingService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: CreateAccountCommand) {
    // Остаток криптовалюты зачислит её начальная позиция, остальные заданы сразу.
    const account = Account.create(
      crypto.randomUUID(),
      command.userId,
      command.name,
      command.icon,
      command.color,
      command.type,
      command.order,
      command.balances.map((b) => (isOpeningPosition(b) ? { ...b, balance: 0 } : b)),
      command.typeFields,
    );

    await this.dataSource.transaction(async (manager) => {
      const posting = this.posting.open(command.userId, manager);
      posting.openAccount(account);
      for (const balance of command.balances.filter(isOpeningPosition)) {
        posting.add(openingPosition(account, balance));
      }
      await posting.commit();
    });

    return toAccountResponse(account);
  }
}

function isOpeningPosition({ currency, balance }: BalanceInput): boolean {
  return !isFiatCurrencyCode(currency) && roundToCurrency(balance, currency) > 0;
}

/**
 * Криптовалюта в форме счёта — начальная позиция без суммы: снимок фиксирует курс на день
 * ввода, иначе средняя цена плыла бы за курсом.
 */
function openingPosition(account: Account, { currency, balance }: BalanceInput): Transaction {
  return Transaction.createOpeningPosition(
    crypto.randomUUID(),
    account.userId,
    account.id,
    balance,
    currency,
    account.createdAt,
    null,
  );
}
