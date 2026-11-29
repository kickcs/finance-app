import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CommandBus } from '@nestjs/cqrs';
import { SyncCryptoRatesCommand } from '../commands/sync-crypto-rates/sync-crypto-rates.command';

/** Курсы криптовалют каждые 5 минут; фиат по-прежнему раз в сутки (`RateSyncScheduler`). */
@Injectable()
export class CryptoRateSyncScheduler {
  private readonly logger = new Logger(CryptoRateSyncScheduler.name);

  constructor(private readonly commandBus: CommandBus) {}

  @Cron('*/5 * * * *')
  async handleCron(): Promise<void> {
    try {
      await this.commandBus.execute(new SyncCryptoRatesCommand());
    } catch (error) {
      this.logger.warn(
        `Crypto rate sync failed, keeping last rates: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
