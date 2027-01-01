import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DebtIssuanceService, type IssueDebtResultDto } from '../../issuance';
import { IssueDebtCommand } from './issue-debt.command';

/** Выдача Долга: правила и записи живут в `DebtIssuanceService`. */
@CommandHandler(IssueDebtCommand)
export class IssueDebtHandler implements ICommandHandler<IssueDebtCommand> {
  constructor(private readonly issuance: DebtIssuanceService) {}

  execute(command: IssueDebtCommand): Promise<IssueDebtResultDto> {
    return this.issuance.issue(command);
  }
}
