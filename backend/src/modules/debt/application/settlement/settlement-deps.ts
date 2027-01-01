import type { CommandBus } from '@nestjs/cqrs';
import type { DataSource } from 'typeorm';
import type { IDebtRepository } from '../../domain/repositories';
import type { RecordKeysService } from '../linked-records';

/** Зависимости расчётов, которые сервис передаёт функциям папки. */
export interface SettlementDeps {
  debtRepository: IDebtRepository;
  commandBus: CommandBus;
  dataSource: DataSource;
}

/** Новый Расчёт пишется под ключом повтора. */
export interface WriterDeps extends SettlementDeps {
  recordKeys: RecordKeysService;
}
