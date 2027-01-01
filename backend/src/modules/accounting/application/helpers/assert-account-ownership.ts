import type { EntityManager } from 'typeorm';
import { type IAccountRepository } from '../../domain/repositories/account.repository.interface';
import { assertAccountOwner } from './account-rows';

/** Счёт есть и принадлежит пользователю; иначе 404 или 403. */
export async function assertAccountOwnership(
  accountRepository: IAccountRepository,
  accountId: string,
  userId: string,
  manager?: EntityManager,
): Promise<void> {
  assertAccountOwner(await accountRepository.findOwner(accountId, manager), userId);
}
