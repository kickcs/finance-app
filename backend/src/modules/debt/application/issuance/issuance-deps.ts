import type { CommandBus } from '@nestjs/cqrs';
import type { DataSource, EntityManager } from 'typeorm';
import type { IDebtRepository } from '../../domain/repositories';
import type { LinkedRecordsService } from '../linked-records';
import type { DebtSettlementService } from '../settlement';

/** Зависимости, которые сервис передаёт функциям папки. */
export interface IssuanceDeps {
  debtRepository: IDebtRepository;
  commandBus: CommandBus;
  dataSource: DataSource;
  linkedRecords: LinkedRecordsService;
  settlement: DebtSettlementService;
}

/**
 * Запросы с id клиента идут у одного пользователя по очереди: повтор, пришедший вместе с первым
 * запросом, увидит уже записанное. Берётся раньше всех остальных замков.
 */
export async function lockIssuance(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`debt-issue:${userId}`]);
}
