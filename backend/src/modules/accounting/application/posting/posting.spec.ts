import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PostingService, type Posting } from './posting';
import { Account } from '../../domain/aggregates/account';
import { Transaction } from '../../domain/aggregates/transaction';
import type { IAccountRepository } from '../../domain/repositories/account.repository.interface';
import type { ITransactionRepository } from '../../domain/repositories/transaction.repository.interface';
import { UsdValuationService } from '../../../crypto/application/services/usd-valuation.service';
import type { IExchangeRateCache } from '../../../exchange/application/services/exchange-rate-cache.service';

const BTC = 'CRYPTO:BITCOIN';
const USER = 'user-1';
const now = new Date('2026-10-12T12:00:00Z');
const manager = {} as EntityManager;

type Balances = Record<string, number>;

/** Счета в памяти: чтение отдаёт свежий экземпляр, `log` помнит порядок обращений. */
class Ledgerbook {
  readonly log: string[] = [];
  readonly records = new Map<string, Transaction>();
  btcRate: number | null = 80_000;
  private readonly owners = new Map<string, string>();

  constructor(readonly balances: Record<string, Balances>) {
    for (const id of Object.keys(balances)) this.owners.set(id, USER);
  }

  foreign(id: string, balances: Balances): void {
    this.balances[id] = balances;
    this.owners.set(id, 'user-2');
  }

  open(): Posting {
    const accounts = {
      lockForUpdate: (ids: string[]) => {
        this.log.push(`lock ${ids.join(',')}`);
        return Promise.resolve();
      },
      findByIdForUpdate: (id: string) => {
        this.log.push(`read ${id}`);
        return Promise.resolve(this.account(id));
      },
      save: (account: Account) => {
        this.log.push(`save ${account.id}`);
        this.owners.set(account.id, account.userId);
        this.balances[account.id] = Object.fromEntries(
          account.balances.map((b) => [b.currencyCode, b.balanceAmount]),
        );
        return Promise.resolve(account);
      },
      existsForUser: (id: string, userId: string) =>
        Promise.resolve(this.owners.get(id) === userId),
      exists: (id: string) => Promise.resolve(this.owners.has(id)),
    } as unknown as IAccountRepository;
    const transactions = {
      saveMany: (records: Transaction[]) => {
        for (const record of records) {
          this.log.push(`write ${record.id}`);
          this.records.set(record.id, record);
        }
        return Promise.resolve(records);
      },
      deleteMany: (ids: string[]) => {
        for (const id of ids) {
          this.log.push(`delete ${id}`);
          this.records.delete(id);
        }
        return Promise.resolve();
      },
    } as unknown as ITransactionRepository;
    const rates = {
      resolve: (from: string) =>
        from === BTC && this.btcRate !== null ? { rate: this.btcRate } : null,
    } as unknown as IExchangeRateCache;
    return new PostingService(transactions, accounts, new UsdValuationService(rates)).open(
      USER,
      manager,
    );
  }

  async post(...records: Transaction[]): Promise<void> {
    const posting = this.open();
    for (const record of records) posting.add(record);
    await posting.commit();
  }

  async edit(record: Transaction, data: Parameters<Transaction['update']>[0]): Promise<void> {
    const posting = this.open();
    posting.edit(record, () => {
      record.update(data);
    });
    await posting.commit();
  }

  private account(id: string): Account | null {
    const owner = this.owners.get(id);
    if (!owner) return null;
    const balances = Object.entries(this.balances[id]).map(([currency, balance]) => ({
      currency,
      balance,
    }));
    return Account.create(id, owner, id, 'wallet', '#000', 'basic', 0, balances);
  }
}

const expense = (id: string, accountId: string, amount: number, currency = 'UZS') =>
  Transaction.createExpense(id, USER, accountId, 'food', amount, currency, now);
const income = (id: string, accountId: string, amount: number, currency = 'UZS') =>
  Transaction.createIncome(id, USER, accountId, 'salary', amount, currency, now);
const transfer = (
  id: string,
  [from, amount, currency]: [string, number, string],
  [to, toAmount, toCurrency]: [string, number, string],
) =>
  Transaction.createTransfer(
    id,
    USER,
    from,
    to,
    'transfer',
    amount,
    currency,
    toAmount,
    toCurrency,
    now,
  );
const adjustment = (id: string, accountId: string, amount: number, isNegative: boolean) =>
  Transaction.createAdjustment(id, USER, accountId, amount, 'UZS', now, isNegative);
const forgiven = (id: string, accountId: string) =>
  Transaction.createExpense(
    id,
    USER,
    accountId,
    'debt_forgiven',
    100,
    'UZS',
    now,
    undefined,
    false,
    'debt-1',
    true,
  );

describe('Posting', () => {
  let book: Ledgerbook;

  beforeEach(() => {
    book = new Ledgerbook({ card: { UZS: 1000 }, cash: { UZS: 500 } });
  });

  describe('новая операция', () => {
    it.each<[string, () => Transaction, Record<string, Balances>]>([
      ['доход', () => income('t', 'card', 100), { card: { UZS: 1100 }, cash: { UZS: 500 } }],
      ['расход', () => expense('t', 'card', 100), { card: { UZS: 900 }, cash: { UZS: 500 } }],
      [
        'расход больше остатка уводит счёт в минус',
        () => expense('t', 'card', 1500),
        { card: { UZS: -500 }, cash: { UZS: 500 } },
      ],
      [
        'перевод',
        () => transfer('t', ['card', 100, 'UZS'], ['cash', 100, 'UZS']),
        { card: { UZS: 900 }, cash: { UZS: 600 } },
      ],
      [
        'перевод в валюту, которой на счёте не было',
        () => transfer('t', ['card', 100, 'UZS'], ['cash', 0.01, 'USD']),
        { card: { UZS: 900 }, cash: { UZS: 500, USD: 0.01 } },
      ],
      [
        'конвертация внутри счёта',
        () => transfer('t', ['card', 100, 'UZS'], ['card', 0.01, 'USD']),
        { card: { UZS: 900, USD: 0.01 }, cash: { UZS: 500 } },
      ],
      [
        'поправка вверх',
        () => adjustment('t', 'card', 100, false),
        { card: { UZS: 1100 }, cash: { UZS: 500 } },
      ],
      [
        'поправка вниз',
        () => adjustment('t', 'card', 100, true),
        { card: { UZS: 900 }, cash: { UZS: 500 } },
      ],
      [
        'информационная запись',
        () => forgiven('t', 'card'),
        { card: { UZS: 1000 }, cash: { UZS: 500 } },
      ],
    ])('%s', async (_name, make, expected) => {
      await book.post(make());

      expect(book.balances).toEqual(expected);
      expect(book.records.has('t')).toBe(true);
    });

    it('операция и комиссия на одном счёте складываются, дробная ошибка не копится', async () => {
      book.balances.card = { USD: 1 };

      await book.post(expense('t1', 'card', 0.1, 'USD'), expense('t2', 'card', 0.2, 'USD'));

      expect(book.balances.card).toEqual({ USD: 0.7 });
      expect(book.log.filter((line) => line === 'save card')).toHaveLength(1);
    });
  });

  // Правка из любого состояния в любое обязана оставить остатки, будто операция сразу была такой.
  describe('правка равна удалению и новой записи', () => {
    const states: [string, () => Transaction][] = [
      ['расход', () => expense('t', 'card', 100)],
      ['расход на другом счёте', () => expense('t', 'cash', 70)],
      ['расход в другой валюте', () => expense('t', 'card', 5, 'USD')],
      ['доход', () => income('t', 'cash', 100)],
      ['перевод', () => transfer('t', ['card', 100, 'UZS'], ['cash', 90, 'UZS'])],
      ['обратный перевод', () => transfer('t', ['cash', 30, 'UZS'], ['card', 30, 'UZS'])],
      ['конвертация', () => transfer('t', ['card', 100, 'UZS'], ['card', 8, 'USD'])],
      ['поправка вниз', () => adjustment('t', 'card', 40, true)],
    ];
    const pairs = states.flatMap(([from, before]) =>
      states.map(([to, after]) => [from, to, before, after] as const),
    );

    it.each(pairs)('%s → %s', async (_from, _to, before, after) => {
      const target = after();
      const posted = new Ledgerbook({ card: { UZS: 1000, USD: 0 }, cash: { UZS: 500 } });
      await posted.post(after());
      book.balances.card = { UZS: 1000, USD: 0 };
      const record = before();
      await book.post(record);

      await book.edit(record, {
        type: target.typeValue,
        accountId: target.accountId,
        amount: target.amountValue,
        currency: target.currency,
        isDebtRelated: target.isDebtRelated,
        toAccountId: target.toAccountId,
        toAmount: target.toAmountValue,
        toCurrency: target.toCurrency,
      });
      expect(book.balances).toEqual(posted.balances);

      const removal = book.open();
      removal.remove(record);
      await removal.commit();
      expect(book.balances).toEqual({ card: { UZS: 1000, USD: 0 }, cash: { UZS: 500 } });
      expect(book.records.size).toBe(0);
    });
  });

  it('правка без движения денег счетов не запирает и не пишет', async () => {
    const record = expense('t', 'card', 100);
    await book.post(record);
    book.log.length = 0;

    await book.edit(record, { description: 'Кофе', categoryId: 'cafe' });

    expect(book.log).toEqual(['write t']);
  });

  it('перевод, чей получатель удалён, правится по счёту-источнику', async () => {
    const record = transfer('t', ['card', 100, 'UZS'], ['cash', 100, 'UZS']);
    record.update({ toAccountId: null });
    await book.post(record);

    await book.edit(record, { amount: 150 });

    expect(book.balances).toEqual({ card: { UZS: 850 }, cash: { UZS: 500 } });
  });

  it('счета запираются одним запросом до чтения и пишутся раньше операций, удаление — последним', async () => {
    const old = expense('old', 'cash', 10);
    await book.post(old);
    book.log.length = 0;

    const posting = book.open();
    posting.remove(old);
    posting.add(expense('new', 'card', 10));
    await posting.commit();

    expect(book.log).toEqual([
      'lock cash,card',
      'read cash',
      'read card',
      'save card',
      'save cash',
      'write new',
      'delete old',
    ]);
  });

  it('уже запертый счёт второй раз не запирается, остаток виден до операций проводки', async () => {
    const posting = book.open();

    expect(await posting.balanceOf('card', 'UZS')).toBe(1000);
    expect(await posting.balanceOf('card', 'USD')).toBe(0);
    posting.add(expense('t', 'card', 100));
    await posting.commit();

    expect(book.log.filter((line) => line.startsWith('lock'))).toEqual(['lock card']);
    expect(book.balances.card).toEqual({ UZS: 900 });
  });

  it('новый счёт пишется раньше операций и не ищется в базе', async () => {
    const posting = book.open();
    posting.openAccount(
      Account.create('new', USER, 'Новый', 'wallet', '#000', 'cash', 0, [
        { currency: 'UZS', balance: 0 },
      ]),
    );
    posting.add(income('t', 'new', 100));
    await posting.commit();

    expect(book.log).toEqual(['save new', 'write t']);
    expect(book.balances.new).toEqual({ UZS: 100 });
  });

  describe('чужой и пропавший счёт', () => {
    beforeEach(() => {
      book.foreign('alien', { UZS: 0 });
    });

    it.each<[string, () => Transaction, typeof NotFoundException | typeof ForbiddenException]>([
      ['расход с чужого счёта', () => expense('t', 'alien', 1), ForbiddenException],
      ['расход с пропавшего счёта', () => expense('t', 'missing', 1), NotFoundException],
      [
        'перевод на чужой счёт',
        () => transfer('t', ['card', 1, 'UZS'], ['alien', 1, 'UZS']),
        ForbiddenException,
      ],
      ['информационная запись на чужом счёте', () => forgiven('t', 'alien'), ForbiddenException],
    ])('%s — отказ без записи', async (_name, make, error) => {
      await expect(book.post(make())).rejects.toThrow(error);

      expect(book.log.some((line) => /^(save|write|delete)/.test(line))).toBe(false);
    });

    it('правка на чужой счёт отклоняется, даже если по нему суммарно ноль', async () => {
      const record = expense('t', 'card', 100);
      await book.post(record);

      await expect(
        book.edit(record, {
          type: 'transfer',
          accountId: 'alien',
          toAccountId: 'alien',
          toAmount: 100,
          toCurrency: 'UZS',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(book.balances.alien).toEqual({ UZS: 0 });
    });
  });

  describe('снимок USD', () => {
    const buy = () => transfer('t', ['card', 900, 'UZS'], ['card', 0.001, BTC]);

    it('ставится новой крипто-операции, фиатной — нет', async () => {
      await book.post(buy(), expense('fiat', 'card', 100));

      expect(book.records.get('t')?.usdValue).toBe(80);
      expect(book.records.get('fiat')?.usdValue).toBeNull();
    });

    it('конвертация, ставшая расходом, снимок теряет', async () => {
      const record = buy();
      await book.post(record);

      await book.edit(record, { type: 'expense', categoryId: 'food' });

      expect(record.usdValue).toBeNull();
    });

    it('правка без новых сумм оставляет прежний курс, с новыми — берёт текущий', async () => {
      const record = buy();
      await book.post(record);
      book.btcRate = 100_000;

      await book.edit(record, { description: 'Покупка' });
      expect(record.usdValue).toBe(80);

      await book.edit(record, { toAmount: 0.002, toCurrency: BTC });
      expect(record.usdValue).toBe(200);
    });

    it('стоимость, названная пользователем, не переоценивается', async () => {
      const opening = Transaction.createOpeningPosition('o', USER, 'card', 1, BTC, now, 30_000);

      await book.post(opening);

      expect(opening.usdValue).toBe(30_000);
      expect(book.balances.card).toEqual({ UZS: 1000, [BTC]: 1 });
    });
  });
});
