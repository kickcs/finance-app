import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CommandBus } from '@nestjs/cqrs';
import { SnapshotPortfolioValuesCommand } from '../commands/snapshot-portfolio-values/snapshot-portfolio-values.command';

/**
 * Снимок стоимости портфеля раз в сутки, под конец дня в часовом поясе профилей по умолчанию.
 * Пропущенный день не досчитывается: курса на прошлую дату нет.
 */
@Injectable()
export class PortfolioSnapshotScheduler {
  private readonly logger = new Logger(PortfolioSnapshotScheduler.name);

  constructor(private readonly commandBus: CommandBus) {}

  @Cron('55 23 * * *', { timeZone: 'Asia/Tashkent' })
  async handleCron(): Promise<void> {
    try {
      await this.commandBus.execute(new SnapshotPortfolioValuesCommand(new Date()));
    } catch (error) {
      this.logger.error(
        `Portfolio snapshot failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
