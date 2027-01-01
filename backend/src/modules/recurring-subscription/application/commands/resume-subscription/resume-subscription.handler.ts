import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, NotFoundException } from '@nestjs/common';
import { ResumeSubscriptionCommand } from './resume-subscription.command';
import {
  IRecurringSubscriptionRepository,
  RECURRING_SUBSCRIPTION_REPOSITORY,
} from '../../../domain/repositories';
import { SubscriptionResponseMapper } from '../../mappers';
import { TimezoneUserResolverService } from '../../services/timezone-user-resolver.service';

@CommandHandler(ResumeSubscriptionCommand)
export class ResumeSubscriptionHandler implements ICommandHandler<ResumeSubscriptionCommand> {
  constructor(
    @Inject(RECURRING_SUBSCRIPTION_REPOSITORY)
    private readonly repository: IRecurringSubscriptionRepository,
    private readonly timezoneUserResolver: TimezoneUserResolverService,
  ) {}

  async execute(command: ResumeSubscriptionCommand) {
    const subscription = await this.repository.findById(command.id);
    if (subscription?.userId !== command.userId) {
      throw new NotFoundException('Subscription not found');
    }

    subscription.resume(await this.timezoneUserResolver.todayOf(command.userId));

    const saved = await this.repository.save(subscription);
    return SubscriptionResponseMapper.toResponse(saved);
  }
}
