import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DebtIssuanceService, type SplitExpenseResultDto } from '../../issuance';
import { SplitExpenseCommand } from './split-expense.command';

/** Раздельный расход: правила и записи живут в `DebtIssuanceService`. */
@CommandHandler(SplitExpenseCommand)
export class SplitExpenseHandler implements ICommandHandler<SplitExpenseCommand> {
  constructor(private readonly issuance: DebtIssuanceService) {}

  execute(command: SplitExpenseCommand): Promise<SplitExpenseResultDto> {
    return this.issuance.split(command);
  }
}
