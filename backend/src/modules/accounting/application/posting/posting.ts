import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Account } from '../../domain/aggregates/account';
import type { Transaction } from '../../domain/aggregates/transaction';
import {
  ACCOUNT_REPOSITORY,
  IAccountRepository,
} from '../../domain/repositories/account.repository.interface';
import {
  ITransactionRepository,
  TRANSACTION_REPOSITORY,
} from '../../domain/repositories/transaction.repository.interface';
import { balanceEffects, type BalanceEffect } from '../../domain/services';
import { UsdValuationService } from '../../../crypto/application/services/usd-valuation.service';
import { assertAccountOwnership } from '../helpers/assert-account-ownership';
import { BalanceLedger, type BalanceDelta } from './balance-ledger';

/** Единственный путь, которым операции двигают остатки счетов. */
@Injectable()
export class PostingService {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accountRepository: IAccountRepository,
    private readonly usdValuation: UsdValuationService,
  ) {}

  /** Проводка живёт внутри одной транзакции БД, на каждую — новая. */
  open(userId: string, manager: EntityManager): Posting {
    return new Posting(
      this.transactionRepository,
      this.accountRepository,
      this.usdValuation,
      userId,
      manager,
    );
  }
}

/**
 * Проводка: обработчик говорит, какие операции появились, изменились и ушли, а остатки, замки
 * счетов и снимок USD выводит `commit`. Правленые и удаляемые операции уже должны быть под замком:
 * порядок замков — долги, операции, счета.
 */
export class Posting {
  private readonly ledger = new BalanceLedger();
  private readonly written = new Set<Transaction>();
  private readonly removed: Transaction[] = [];
  /** Счета, по которым идут деньги. */
  private readonly moved = new Set<string>();
  /** Счета, которые операция назвала заново: чужой не пройдёт, даже если деньги по нему не идут. */
  private readonly named = new Set<string>();
  private readonly opened = new Set<string>();
  private readonly locked = new Set<string>();
  /** Каждый счёт в одном экземпляре: второе сохранение затёрло бы первое. */
  private readonly accounts = new Map<string, Account>();

  constructor(
    private readonly transactionRepository: ITransactionRepository,
    private readonly accountRepository: IAccountRepository,
    private readonly usdValuation: UsdValuationService,
    private readonly userId: string,
    private readonly manager: EntityManager,
  ) {}

  /** Запереть счета раньше `commit`, если от их состояния зависит сама операция. */
  async lock(accountIds: readonly (string | null | undefined)[]): Promise<void> {
    const ids = [...new Set(accountIds)].filter(
      (id): id is string => !!id && !this.locked.has(id) && !this.opened.has(id),
    );
    if (ids.length === 0) return;
    await this.accountRepository.lockForUpdate(ids, this.manager);
    for (const id of ids) this.locked.add(id);
  }

  /** Остаток под замком, без операций этой проводки. */
  async balanceOf(accountId: string, currency: string): Promise<number> {
    await this.lock([accountId]);
    return (await this.load(accountId)).getTotalBalance(currency);
  }

  /** Новый счёт: запишется раньше операций, которые на него ссылаются. */
  openAccount(account: Account): void {
    this.opened.add(account.id);
    this.accounts.set(account.id, account);
  }

  add(record: Transaction): void {
    this.move([], effectsOf(record));
    this.name(accountsOf(record));
    this.written.add(record);
  }

  /** `change` правит запись на месте; прежнее влияние на остатки снимается до правки. */
  edit(record: Transaction, change: () => void): void {
    const effectsBefore = effectsOf(record);
    const accountsBefore = accountsOf(record);
    change();
    this.move(effectsBefore, effectsOf(record));
    this.name(accountsOf(record).filter((id) => !accountsBefore.includes(id)));
    this.written.add(record);
  }

  remove(record: Transaction): void {
    this.move(effectsOf(record), []);
    this.removed.push(record);
  }

  /** На сколько проводка сдвинет остатки; нулевых сдвигов нет. */
  get deltas(): BalanceDelta[] {
    return this.ledger.deltas();
  }

  /** Последовательно: транзакция БД идёт по одному соединению. */
  async commit(): Promise<void> {
    await this.lock([...this.moved]);
    for (const id of this.moved) await this.load(id);
    for (const id of this.named) {
      if (this.accounts.has(id)) continue;
      await assertAccountOwnership(this.accountRepository, id, this.userId, this.manager);
    }

    const changed = new Set(this.opened);
    for (const { accountId, currency, delta } of this.deltas) {
      (await this.load(accountId)).applyDelta(delta, currency);
      changed.add(accountId);
    }
    for (const id of changed) {
      await this.accountRepository.save(await this.load(id), this.manager);
    }

    const written = [...this.written];
    for (const record of written) this.usdValuation.stamp(record);
    await this.transactionRepository.saveMany(written, this.manager);
    await this.transactionRepository.deleteMany(
      this.removed.map((record) => record.id),
      this.manager,
    );
  }

  private move(before: BalanceEffect[], after: BalanceEffect[]): void {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.ledger.addEffects(before, -1);
    this.ledger.addEffects(after, 1);
    for (const effect of [...before, ...after]) this.moved.add(effect.accountId);
  }

  private name(accountIds: string[]): void {
    for (const id of accountIds) this.named.add(id);
  }

  /** Свой счёт; несуществующий — 404, чужой — 403. */
  private async load(accountId: string): Promise<Account> {
    const loaded = this.accounts.get(accountId);
    if (loaded) return loaded;

    const account = await this.accountRepository.findByIdForUpdate(accountId, this.manager);
    if (!account) throw new NotFoundException('Account not found');
    if (account.userId !== this.userId) {
      throw new ForbiddenException('Account does not belong to user');
    }
    this.accounts.set(accountId, account);
    return account;
  }
}

/** Информационная запись остатков не двигает. */
function effectsOf(record: Transaction): BalanceEffect[] {
  if (record.isInformational) return [];
  return balanceEffects({
    type: record.typeValue,
    accountId: record.accountId,
    amount: record.amountValue,
    currency: record.currency,
    isDebtRelated: record.isDebtRelated,
    toAccountId: record.toAccountId,
    toAmount: record.toAmountValue,
    toCurrency: record.toCurrency,
  });
}

function accountsOf(record: Transaction): string[] {
  return [record.accountId, record.toAccountId].filter((id) => id !== null);
}
