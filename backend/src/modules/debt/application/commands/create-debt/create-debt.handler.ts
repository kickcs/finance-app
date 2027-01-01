import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DebtIssuanceService } from '../../issuance';
import type { DebtResponseDto } from '../../mappers/debt-response.mapper';
import { CreateDebtCommand } from './create-debt.command';

/** Прежний вход клиентов из кэша: правила и записи живут в `DebtIssuanceService`. */
@CommandHandler(CreateDebtCommand)
export class CreateDebtHandler implements ICommandHandler<CreateDebtCommand> {
  constructor(private readonly issuance: DebtIssuanceService) {}

  execute(command: CreateDebtCommand): Promise<DebtResponseDto> {
    return this.issuance.record(command);
  }
}
