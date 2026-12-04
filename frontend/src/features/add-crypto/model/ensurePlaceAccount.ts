import { accountsApi } from '@/entities/account/api/accountsApi';
import type { AccountWithBalances } from '@/entities/account';
import { PLACE_ACCOUNT_ICON, resolvePlaceTarget, type PlaceChoice } from './places';

export interface PlaceAccount {
  accountId: string;
  name: string;
  /** Счёт создан этим вызовом: если операция не пройдёт, его надо убрать. */
  created: boolean;
}

export class PlaceUnresolvedError extends Error {
  constructor() {
    super('Place has no name or its account is gone');
    this.name = 'PlaceUnresolvedError';
  }
}

/**
 * Счёт для места: существующий (выбранный или с тем же именем без учёта регистра) или новый —
 * обычный счёт без балансов, имя и цвет от места. Списка счетов из кэша достаточно: дубль по
 * имени, созданный в соседней вкладке, не страшен, а лишний запрос перед каждым сохранением — да.
 */
export async function ensurePlaceAccount(params: {
  userId: string;
  place: PlaceChoice;
  otherName?: string;
  accounts: readonly AccountWithBalances[];
}): Promise<PlaceAccount> {
  const target = resolvePlaceTarget(params.place, params.accounts, params.otherName);
  if (!target) throw new PlaceUnresolvedError();
  if (target.kind === 'existing') {
    return { accountId: target.account.id, name: target.account.name, created: false };
  }
  const account = await accountsApi.createWithBalances(
    {
      user_id: params.userId,
      name: target.name,
      icon: PLACE_ACCOUNT_ICON,
      color: target.color,
      type: 'basic',
    },
    [],
  );
  return { accountId: account.id, name: account.name, created: true };
}

/** Откат: пустой счёт, ради которого операция так и не записалась. `false` — убрать не вышло. */
export async function discardPlaceAccount(account: PlaceAccount): Promise<boolean> {
  if (!account.created) return true;
  try {
    await accountsApi.delete(account.accountId);
    return true;
  } catch (e) {
    console.error('Failed to roll back place account:', e);
    return false;
  }
}
