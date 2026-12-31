import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type IAccountRepository } from '../../domain/repositories/account.repository.interface';

/**
 * Verifies that the account exists and belongs to the given user.
 * Uses a lightweight COUNT query instead of full entity hydration.
 */
export async function assertAccountOwnership(
  accountRepository: IAccountRepository,
  accountId: string,
  userId: string,
  manager?: EntityManager,
): Promise<void> {
  const existsForUser = await accountRepository.existsForUser(accountId, userId, manager);

  if (existsForUser) return;

  // Distinguish "not found" from "wrong user" for proper HTTP status
  const exists = await accountRepository.exists(accountId, manager);

  if (!exists) {
    throw new NotFoundException('Account not found');
  }

  throw new ForbiddenException('Access denied');
}
