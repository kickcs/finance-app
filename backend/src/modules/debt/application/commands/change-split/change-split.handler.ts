import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DebtIssuanceService, type SplitExpenseResultDto } from '../../issuance';
import { ChangeSplitCommand } from './change-split.command';

/** Правка раздельного расхода: правила и записи живут в `DebtIssuanceService`. */
@CommandHandler(ChangeSplitCommand)
export class ChangeSplitHandler implements ICommandHandler<ChangeSplitCommand> {
  constructor(private readonly issuance: DebtIssuanceService) {}

  execute(command: ChangeSplitCommand): Promise<SplitExpenseResultDto> {
    return this.issuance.changeSplit(command);
  }
}
