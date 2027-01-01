import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DebtIssuanceService } from '../../issuance';
import type { DebtResponseDto } from '../../mappers/debt-response.mapper';
import { UpdateDebtCommand } from './update-debt.command';

/** Правка Долга: правила и записи живут в `DebtIssuanceService`. */
@CommandHandler(UpdateDebtCommand)
export class UpdateDebtHandler implements ICommandHandler<UpdateDebtCommand> {
  constructor(private readonly issuance: DebtIssuanceService) {}

  execute(command: UpdateDebtCommand): Promise<DebtResponseDto> {
    return this.issuance.edit(command);
  }
}
