import { Inject, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  CARD_MAPPING_REPOSITORY,
  type ICardMappingRepository,
} from '../../../domain/repositories/card-mapping.repository.interface';
import { ReconciliationService } from '../../reconciliation/reconciliation.service';
import { HideDivergenceCommand } from './hide-divergence.command';

@CommandHandler(HideDivergenceCommand)
export class HideDivergenceHandler implements ICommandHandler<HideDivergenceCommand> {
  constructor(
    @Inject(CARD_MAPPING_REPOSITORY) private readonly cardRepo: ICardMappingRepository,
    private readonly reconciliation: ReconciliationService,
  ) {}

  async execute({ userId, cardMask, difference }: HideDivergenceCommand) {
    const hidden =
      difference === null ? null : { difference, at: await this.checkedAt(userId, cardMask) };
    if (!(await this.cardRepo.setHidden(userId, cardMask, hidden))) {
      throw new NotFoundException('Карта не привязана к счёту');
    }
    return { success: true };
  }

  private async checkedAt(userId: string, cardMask: string): Promise<Date> {
    const divergences = await this.reconciliation.divergences(userId);
    return divergences.find((item) => item.cardMask === cardMask)?.checkedAt ?? new Date();
  }
}
