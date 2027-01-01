import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, Between, SelectQueryBuilder } from 'typeorm';
import { Transaction } from '../../../domain/aggregates/transaction';
import {
  ITransactionRepository,
  PaginatedResult,
  PaginationOptions,
  BulkRow,
  BulkSelection,
  BulkSelectionResult,
  TransactionFilter,
  TransactionsSummary,
  PeriodRow,
  PeriodRowsOptions,
  TransactionWithReturns,
  HashtagResult,
} from '../../../domain/repositories/transaction.repository.interface';
import { TransactionOrmEntity } from '../typeorm/transaction.orm-entity';
import { TransactionMapper } from '../mappers/transaction.mapper';
import {
  ALL_DEBT_CATEGORY_IDS,
  DEBT_CATEGORY_IDS,
} from '../../../domain/constants/default-categories';
import { TAG_BOUNDARY_CHARS } from '../../../domain/constants/hashtag';
import { lockedForBulkSql } from './bulk-eligibility';
import { debtFeeSql } from '../../../../debt/application/linked-records';
import { returnedSql } from './debt-returns-sql';

// created_at is stored with microseconds in Postgres, but cursors round-trip
// through JS Dates (ms precision). Both the ORDER BY and the cursor condition
// truncate to ms so rows in the same millisecond compare as equal and the id
// tiebreaker decides — otherwise such rows are skipped on page boundaries.
const TRUNCATED_CREATED_AT = "date_trunc('milliseconds', t.created_at)";

const CURSOR_CONDITION_WITH_ID =
  `(t.date < :cursorDate` +
  ` OR (t.date = :cursorDate AND ${TRUNCATED_CREATED_AT} < :cursorCreatedAt)` +
  ` OR (t.date = :cursorDate AND ${TRUNCATED_CREATED_AT} = :cursorCreatedAt AND t.id < :cursorId))`;

const TAG_END = `(?:[${TAG_BOUNDARY_CHARS}]|$)`;

// Знак суммы для итога: доход плюс, расход минус, корректировка по направлению (`is_debt_related`
// у неё значит «минус»); перевод и информационная строка денег не двигают. Совпадение с
// `BalanceCalculationService.nonTransferDirection` держит test/history-filters.e2e-spec.ts.
const SIGNED_AMOUNT_SQL = `COALESCE(SUM(CASE
  WHEN COALESCE(t.is_informational, false) THEN 0
  WHEN t.type = 'income' THEN t.amount
  WHEN t.type = 'expense' THEN -t.amount
  WHEN t.type = 'adjustment' THEN CASE WHEN COALESCE(t.is_debt_related, false) THEN -t.amount ELSE t.amount END
  ELSE 0
END), 0)`;

/** Регэксп тега для `~*`: символы тега — буквально, дальше обязательна граница. */
function tagPattern(tag: string): string {
  return `#${tag.replace(/[^\p{L}\p{N}_]/gu, '\\$&')}${TAG_END}`;
}

/** Шаблон ILIKE «содержит»: `%`, `_` и `\` из ввода ищутся буквально (`\` — экранирование по умолчанию). */
function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

const LEGACY_CURSOR_CONDITION =
  '(t.date < :cursorDate OR (t.date = :cursorDate AND t.created_at < :cursorCreatedAt))';

@Injectable()
export class TransactionRepository implements ITransactionRepository {
  constructor(
    @InjectRepository(TransactionOrmEntity)
    private readonly ormRepository: Repository<TransactionOrmEntity>,
  ) {}

  private repo(manager?: EntityManager): Repository<TransactionOrmEntity> {
    return manager ? manager.getRepository(TransactionOrmEntity) : this.ormRepository;
  }

  async findById(id: string, manager?: EntityManager): Promise<Transaction | null> {
    const ormEntity = await this.repo(manager).findOne({ where: { id } });

    if (!ormEntity) {
      return null;
    }

    return TransactionMapper.toDomain(ormEntity);
  }

  async findByUserId(userId: string, limit?: number): Promise<Transaction[]> {
    const query = this.ormRepository
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .orderBy('t.date', 'DESC')
      .addOrderBy('t.created_at', 'DESC');

    if (limit) {
      query.limit(limit);
    }

    const ormEntities = await query.getMany();
    return ormEntities.map((entity) => TransactionMapper.toDomain(entity));
  }

  async findByAccountId(accountId: string): Promise<Transaction[]> {
    const ormEntities = await this.ormRepository.find({
      where: { accountId },
      order: { date: 'DESC' },
      take: 1000,
    });

    return ormEntities.map((entity) => TransactionMapper.toDomain(entity));
  }

  async findByAccountIdWithIncoming(accountId: string, limit = 100): Promise<Transaction[]> {
    // Parallel queries with shared limit, merge + sort in JS (bounded by limit)
    const [outgoing, incoming] = await Promise.all([
      this.ormRepository
        .createQueryBuilder('t')
        .where('t.account_id = :accountId', { accountId })
        .orderBy('t.date', 'DESC')
        .addOrderBy('t.created_at', 'DESC')
        .limit(limit)
        .getMany(),
      this.ormRepository
        .createQueryBuilder('t')
        .where('t.to_account_id = :accountId', { accountId })
        .andWhere('t.type = :type', { type: 'transfer' })
        // Конвертация внутри счёта уже пришла исходящей — без этого строка задвоится.
        .andWhere('t.account_id <> :accountId', { accountId })
        .orderBy('t.date', 'DESC')
        .addOrderBy('t.created_at', 'DESC')
        .limit(limit)
        .getMany(),
    ]);

    return this.mergeByDateDesc(outgoing, incoming, limit).map((entity) =>
      TransactionMapper.toDomain(entity),
    );
  }

  async findByDateRange(userId: string, startDate: Date, endDate: Date): Promise<Transaction[]> {
    const ormEntities = await this.ormRepository.find({
      where: {
        userId,
        date: Between(startDate, endDate),
      },
      order: { date: 'DESC' },
      take: 1000,
    });

    return ormEntities.map((entity) => TransactionMapper.toDomain(entity));
  }

  async findWithCryptoSide(userId: string): Promise<Transaction[]> {
    // Фиат — ровно три латинские буквы (isFiatCurrencyCode), всё прочее — криптовалюта.
    const entities = await this.ormRepository
      .createQueryBuilder('t')
      .where('t.userId = :userId', { userId })
      .andWhere(
        "(t.currency !~ '^[A-Z]{3}$' OR (t.to_currency IS NOT NULL AND t.to_currency !~ '^[A-Z]{3}$'))",
      )
      .orderBy('t.date', 'ASC')
      .addOrderBy('t.createdAt', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .getMany();
    return entities.map((entity) => TransactionMapper.toDomain(entity));
  }

  async save(transaction: Transaction, manager?: EntityManager): Promise<Transaction> {
    const ormEntity = TransactionMapper.toOrm(transaction);
    const savedEntity = await this.repo(manager).save(ormEntity);
    return TransactionMapper.toDomain(savedEntity);
  }

  async saveMany(transactions: Transaction[], manager?: EntityManager): Promise<Transaction[]> {
    if (transactions.length === 0) return [];
    const repo = this.repo(manager);
    const ormEntities = transactions.map((t) => TransactionMapper.toOrm(t));

    // Chunk to stay within PostgreSQL's ~32767 parameter limit.
    // Each transaction has ~15 columns, so 500 rows per chunk is safe.
    const CHUNK_SIZE = 500;
    const saved: TransactionOrmEntity[] = [];
    for (let i = 0; i < ormEntities.length; i += CHUNK_SIZE) {
      const chunk = ormEntities.slice(i, i + CHUNK_SIZE);
      const result = await repo.save(chunk);
      saved.push(...result);
    }

    return saved.map((entity) => TransactionMapper.toDomain(entity));
  }

  async delete(id: string, manager?: EntityManager): Promise<void> {
    await this.repo(manager).delete(id);
  }

  async deleteMany(ids: readonly string[], manager?: EntityManager): Promise<void> {
    if (ids.length === 0) return;
    // Кусками: число параметров одного запроса ограничено.
    const CHUNK_SIZE = 1000;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      await this.repo(manager).delete(ids.slice(i, i + CHUNK_SIZE));
    }
  }

  async deleteByAccountId(accountId: string, manager?: EntityManager): Promise<void> {
    const repo = this.repo(manager);
    // Sequential: a transactional EntityManager runs on a single connection,
    // parallel queries on it are not safe.
    await repo.delete({ accountId });
    await repo.delete({ toAccountId: accountId, type: 'transfer' });
  }

  async countByAccountId(accountId: string): Promise<number> {
    const [outgoing, incoming] = await Promise.all([
      this.ormRepository.count({ where: { accountId } }),
      this.ormRepository.count({
        where: { toAccountId: accountId, type: 'transfer' },
      }),
    ]);
    return outgoing + incoming;
  }

  async exists(id: string): Promise<boolean> {
    const count = await this.ormRepository.count({ where: { id } });
    return count > 0;
  }

  async findPaymentSiblings(
    transactions: Transaction[],
    manager?: EntityManager,
  ): Promise<Map<string, Transaction>> {
    const siblings = new Map<string, Transaction>();
    const groupIds = [
      ...new Set(transactions.map((t) => t.paymentGroupId).filter((id) => id !== null)),
    ];
    if (groupIds.length === 0) {
      return siblings;
    }

    const rows = await this.repo(manager)
      .createQueryBuilder('t')
      .where('t.paymentGroupId IN (:...groupIds)', { groupIds })
      .getMany();

    for (const transaction of transactions) {
      const sibling = rows.find(
        (row) => row.paymentGroupId === transaction.paymentGroupId && row.id !== transaction.id,
      );
      if (sibling) {
        siblings.set(transaction.id, TransactionMapper.toDomain(sibling));
      }
    }
    return siblings;
  }

  async findPaymentSibling(
    transaction: Transaction,
    manager?: EntityManager,
  ): Promise<Transaction | null> {
    if (!transaction.paymentGroupId) {
      return null;
    }
    return (await this.findPaymentSiblings([transaction], manager)).get(transaction.id) ?? null;
  }

  async getPaginated(
    userId: string,
    options: PaginationOptions,
  ): Promise<PaginatedResult<TransactionWithReturns>> {
    let query = this.ormRepository
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .orderBy('t.date', 'DESC')
      // created_at is truncated to ms both here and in the cursor condition:
      // JS Dates round-trip with ms precision, while Postgres stores
      // microseconds — comparing untruncated values skips rows on page
      // boundaries. Ties are broken by id.
      .addOrderBy(TRUNCATED_CREATED_AT, 'DESC')
      .addOrderBy('t.id', 'DESC')
      .limit(options.pageSize);

    if (options.cursorDate && options.cursorCreatedAt) {
      if (options.cursorId) {
        query = query.andWhere(CURSOR_CONDITION_WITH_ID, {
          cursorDate: options.cursorDate,
          cursorCreatedAt: options.cursorCreatedAt,
          cursorId: options.cursorId,
        });
      } else {
        // Legacy cursor without id (older clients): may skip rows that share
        // (date, created_at) on a page boundary, but never duplicates.
        query = query.andWhere(LEGACY_CURSOR_CONDITION, {
          cursorDate: options.cursorDate,
          cursorCreatedAt: options.cursorCreatedAt,
        });
      }
    }

    query = this.applyFilter(query, options);

    const rows = await this.readWithBulkLocked(query);
    const domainItems = rows.map((row) => row.transaction);
    const [siblings, returned] = await Promise.all([
      this.findPaymentSiblings(domainItems),
      this.findReturnedAmounts(domainItems.map((t) => t.id)),
    ]);
    const lastItem = domainItems[domainItems.length - 1];

    const dataWithReturns: TransactionWithReturns[] = rows.map(
      ({ transaction: domain, locked }) =>
        Object.assign(domain, {
          returnedAmount: returned.get(domain.id) ?? 0,
          paymentSibling: siblings.get(domain.id) ?? null,
          bulkLocked: locked,
        }) as TransactionWithReturns,
    );

    return {
      data: dataWithReturns,
      nextCursor: lastItem
        ? {
            date: lastItem.date.toISOString(),
            createdAt: lastItem.createdAt.toISOString(),
            id: lastItem.id,
          }
        : null,
      hasMore: rows.length === options.pageSize,
    };
  }

  async findForBulk(
    userId: string,
    selection: BulkSelection,
    manager: EntityManager,
    options: { lock: boolean },
  ): Promise<BulkSelectionResult> {
    const result: BulkSelectionResult = {
      selected: [],
      siblings: [],
      missingIds: [],
      foreignIds: [],
      overLimit: false,
    };

    if (selection.kind === 'filter') {
      // Один лишний ряд нужен, чтобы отличить «ровно предел» от «больше предела».
      const query = this.applyFilter(
        this.bulkQuery(manager, options.lock).where('t.userId = :userId', { userId }),
        selection.filter,
      ).limit(selection.maxRows + 1);
      const rows = await this.readWithBulkLocked(query);
      if (rows.length > selection.maxRows) {
        return { ...result, overLimit: true };
      }
      result.selected = rows;
    } else {
      const ids = [...new Set(selection.ids)];
      result.selected =
        ids.length === 0
          ? []
          : await this.readWithBulkLocked(
              this.bulkQuery(manager, options.lock)
                .where('t.id IN (:...ids)', { ids })
                .andWhere('t.userId = :userId', { userId }),
            );
      const found = new Set(result.selected.map((row) => row.transaction.id));
      const absent = ids.filter((id) => !found.has(id));
      if (absent.length > 0) {
        // Чужие и несуществующие id различаются: первым отвечают 403, вторым — 409.
        const existing = await this.repo(manager)
          .createQueryBuilder('t')
          .select('t.id', 'id')
          .where('t.id IN (:...absent)', { absent })
          .getRawMany<{ id: string }>();
        const foreign = new Set(existing.map((row) => row.id));
        result.foreignIds = absent.filter((id) => foreign.has(id));
        result.missingIds = absent.filter((id) => !foreign.has(id));
      }
    }

    result.siblings = await this.findBulkSiblings(userId, result.selected, manager, options.lock);
    return result;
  }

  async findByIdsForUpdate(
    ids: readonly string[],
    userId: string,
    manager: EntityManager,
  ): Promise<Transaction[]> {
    if (ids.length === 0) return [];
    const entities = await this.repo(manager)
      .createQueryBuilder('t')
      .setLock('pessimistic_write', undefined, ['t'])
      .where('t.id IN (:...ids)', { ids })
      .andWhere('t.userId = :userId', { userId })
      .orderBy('t.id', 'ASC')
      .getMany();
    return entities.map((entity) => TransactionMapper.toDomain(entity));
  }

  /** Основа запросов массовой правки: порядок по id и запирание строк `t`. */
  private bulkQuery(
    manager: EntityManager,
    lock: boolean,
  ): SelectQueryBuilder<TransactionOrmEntity> {
    const query = this.repo(manager).createQueryBuilder('t').orderBy('t.id', 'ASC');
    if (lock) {
      // Один порядок id у всех массовых операций: пересекающиеся выборки не ждут друг друга по кругу.
      query.setLock('pessimistic_write', undefined, ['t']);
    }
    return query;
  }

  /** Строки запроса по `t` и признак «вне правки», посчитанный в том же запросе. */
  private async readWithBulkLocked(
    query: SelectQueryBuilder<TransactionOrmEntity>,
  ): Promise<BulkRow[]> {
    const { entities, raw } = await query
      .addSelect(lockedForBulkSql('t'), 'bulk_locked')
      .addSelect(debtFeeSql('t'), 'debt_fee')
      .getRawAndEntities<{ t_id: string; bulk_locked: boolean; debt_fee: boolean }>();
    const rawById = new Map(raw.map((row) => [row.t_id, row]));
    return entities.map((entity) => ({
      transaction: TransactionMapper.toDomain(entity),
      locked: rawById.get(entity.id)?.bulk_locked ?? false,
      debtFee: rawById.get(entity.id)?.debt_fee ?? false,
    }));
  }

  /** Вторые половины пар: замок у них свой, долг может ссылаться на любую из частей. */
  private async findBulkSiblings(
    userId: string,
    selected: BulkRow[],
    manager: EntityManager,
    lock: boolean,
  ): Promise<BulkRow[]> {
    const groupIds = [
      ...new Set(
        selected
          .map((row) => row.transaction.paymentGroupId)
          .filter((groupId): groupId is string => groupId !== null),
      ),
    ];
    if (groupIds.length === 0) return [];

    const rows = await this.readWithBulkLocked(
      this.bulkQuery(manager, lock)
        .where('t.paymentGroupId IN (:...groupIds)', { groupIds })
        .andWhere('t.userId = :userId', { userId }),
    );
    const selectedIds = new Set(selected.map((row) => row.transaction.id));
    return rows.filter((row) => !selectedIds.has(row.transaction.id));
  }

  async getSummary(userId: string, filter: TransactionFilter): Promise<TransactionsSummary> {
    const rows = await this.applyFilter(
      this.ormRepository.createQueryBuilder('t').where('t.userId = :userId', { userId }),
      filter,
    )
      .select('t.currency', 'currency')
      .addSelect('COUNT(*)', 'count')
      .addSelect(`COUNT(*) FILTER (WHERE ${lockedForBulkSql('t')})`, 'lockedCount')
      .addSelect(SIGNED_AMOUNT_SQL, 'total')
      .groupBy('t.currency')
      .orderBy('t.currency', 'ASC')
      .getRawMany<{ currency: string; count: string; lockedCount: string; total: string }>();

    return {
      count: rows.reduce((sum, row) => sum + Number(row.count), 0),
      lockedCount: rows.reduce((sum, row) => sum + Number(row.lockedCount), 0),
      totals: rows.map((row) => ({ currency: row.currency, amount: Number(row.total) })),
    };
  }

  async searchPaginated(
    userId: string,
    searchTerm: string,
    pageSize: number,
    cursor?: { date: string; createdAt: string; id?: string },
  ): Promise<PaginatedResult<Transaction>> {
    let query = this.ormRepository
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.description ILIKE :search', { search: containsPattern(searchTerm) })
      .orderBy('t.date', 'DESC')
      .addOrderBy(TRUNCATED_CREATED_AT, 'DESC')
      .addOrderBy('t.id', 'DESC')
      .limit(pageSize);

    if (cursor) {
      if (cursor.id) {
        query = query.andWhere(CURSOR_CONDITION_WITH_ID, {
          cursorDate: cursor.date,
          cursorCreatedAt: cursor.createdAt,
          cursorId: cursor.id,
        });
      } else {
        query = query.andWhere(LEGACY_CURSOR_CONDITION, {
          cursorDate: cursor.date,
          cursorCreatedAt: cursor.createdAt,
        });
      }
    }

    const items = await query.getMany();
    const lastItem = items[items.length - 1];

    return {
      data: items.map((entity) => TransactionMapper.toDomain(entity)),
      nextCursor: lastItem
        ? {
            date: lastItem.date.toISOString(),
            createdAt: lastItem.createdAt.toISOString(),
            id: lastItem.id,
          }
        : null,
      hasMore: items.length === pageSize,
    };
  }

  async getByAccountPaginated(
    accountId: string,
    pageSize: number,
    cursor?: { date: string; createdAt: string; id?: string },
  ): Promise<PaginatedResult<Transaction>> {
    // Request pageSize + 1 from each query to properly detect hasMore
    const fetchLimit = pageSize + 1;

    let outgoingQuery = this.ormRepository
      .createQueryBuilder('t')
      .where('t.account_id = :accountId', { accountId })
      .orderBy('t.date', 'DESC')
      .addOrderBy(TRUNCATED_CREATED_AT, 'DESC')
      .addOrderBy('t.id', 'DESC')
      .limit(fetchLimit);

    let incomingQuery = this.ormRepository
      .createQueryBuilder('t')
      .where('t.to_account_id = :accountId', { accountId })
      .andWhere('t.type = :type', { type: 'transfer' })
      // Конвертация внутри счёта уже пришла исходящей — без этого строка задвоится.
      .andWhere('t.account_id <> :accountId', { accountId })
      .orderBy('t.date', 'DESC')
      .addOrderBy(TRUNCATED_CREATED_AT, 'DESC')
      .addOrderBy('t.id', 'DESC')
      .limit(fetchLimit);

    if (cursor) {
      const cursorCondition = cursor.id ? CURSOR_CONDITION_WITH_ID : LEGACY_CURSOR_CONDITION;
      const cursorParams = {
        cursorDate: cursor.date,
        cursorCreatedAt: cursor.createdAt,
        ...(cursor.id ? { cursorId: cursor.id } : {}),
      };
      outgoingQuery = outgoingQuery.andWhere(cursorCondition, cursorParams);
      incomingQuery = incomingQuery.andWhere(cursorCondition, cursorParams);
    }

    const [outgoing, incoming] = await Promise.all([
      outgoingQuery.getMany(),
      incomingQuery.getMany(),
    ]);

    // Merge and sort, then take pageSize + 1 to check hasMore
    const merged = this.mergeByDateDesc(outgoing, incoming, pageSize + 1);

    // Check if there are more items beyond the requested page
    const hasMore = merged.length > pageSize;
    const data = merged.slice(0, pageSize);
    const lastItem = data[data.length - 1];

    return {
      data: data.map((entity) => TransactionMapper.toDomain(entity)),
      nextCursor: lastItem
        ? {
            date: lastItem.date.toISOString(),
            createdAt: lastItem.createdAt.toISOString(),
            id: lastItem.id,
          }
        : null,
      hasMore,
    };
  }

  async getPeriodRows(userId: string, options: PeriodRowsOptions): Promise<PeriodRow[]> {
    const { startDate, endDate, accountIds, bucket } = options;
    const scope = accountIds?.length ? accountIds : null;
    const accounts = scope ? '$5::uuid[]' : undefined;

    // Возврат уменьшает саму операцию, с которой начался Долг, и не больше её суммы: тогда любой
    // срез — по категориям, за месяц, по дням — складывается в одно и то же число.
    const returned = `CASE t.type
      WHEN 'expense' THEN ${returnedSql('t', { accountIds: accounts })}
      ELSE ${returnedSql('t', { accountIds: accounts, category: DEBT_CATEGORY_IDS.RETURN_FROM_ME })}
    END`;
    const params: unknown[] = [userId, startDate, endDate, ALL_DEBT_CATEGORY_IDS];
    if (scope) params.push(scope);
    let bucketSql = 'NULL';
    if (bucket) {
      params.push(bucket.unit, bucket.timezone);
      // Строка, а не Date: день не должен зависеть от пояса процесса и сессии базы.
      bucketSql = `to_char(date_trunc($${params.length - 1}, t.date AT TIME ZONE $${params.length}), 'YYYY-MM-DD')`;
    }

    const rows: Array<Omit<PeriodRow, 'amount'> & { amount: string }> =
      await this.ormRepository.query(
        `SELECT p.bucket, p.type, p.category_id AS "categoryId",
                c.name AS "categoryName", c.icon AS "categoryIcon", c.color AS "categoryColor",
                p.currency, SUM(p.amount) AS amount
         FROM (
           SELECT n.bucket, n.type, n.category_id,
                  CASE WHEN n.usd_value IS NULL THEN n.currency ELSE 'USD' END AS currency,
                  CASE WHEN n.usd_value IS NULL THEN n.net ELSE n.usd_value * n.net / n.amount END AS amount
           FROM (
             SELECT t.type, t.category_id, t.currency, t.usd_value, t.amount,
                    ${bucketSql} AS bucket,
                    GREATEST(0, t.amount - ${returned}) AS net
             FROM transactions t
             WHERE t.user_id = $1 AND t.date >= $2 AND t.date <= $3
               AND t.type IN ('income', 'expense')
               AND t.is_informational IS NOT TRUE
               AND (t.category_id IN ('${DEBT_CATEGORY_IDS.GIVEN}', '${DEBT_CATEGORY_IDS.TAKEN}')
                 OR (t.is_debt_related IS NOT TRUE AND t.category_id <> ALL($4::text[])))
               ${scope ? 'AND t.account_id = ANY($5::uuid[])' : ''}
           ) n
           WHERE n.net > 0
         ) p
         LEFT JOIN categories c ON c.id::text = p.category_id
         GROUP BY 1, 2, 3, 4, 5, 6, 7
         ORDER BY 1, 2, 3, 7`,
        params,
      );
    return rows.map((row) => ({ ...row, amount: Number(row.amount) }));
  }

  async getHashtags(userId: string): Promise<HashtagResult[]> {
    const result: HashtagResult[] = await this.ormRepository.query(
      `SELECT sub.tag, COUNT(*)::int as count
       FROM (
         SELECT lower(unnest(regexp_matches(description, '#[^${TAG_BOUNDARY_CHARS}]+', 'g'))) as tag
         FROM transactions
         WHERE user_id = $1 AND description LIKE '%#%'
       ) sub
       GROUP BY sub.tag
       ORDER BY count DESC`,
      [userId],
    );

    return result;
  }

  /** Возвраты по операциям страницы; операций без возвратов в карте нет. */
  private async findReturnedAmounts(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows: { id: string; returned: string }[] = await this.ormRepository.query(
      `SELECT x.id, x.returned
       FROM (SELECT t.id, ${returnedSql('t')} AS returned FROM transactions t WHERE t.id = ANY($1)) x
       WHERE x.returned > 0`,
      [ids],
    );
    return new Map(rows.map((row) => [row.id, Number(row.returned)]));
  }

  /** Единственное место условий фильтра: иначе лента, итог и массовая правка возьмут разные строки. */
  private applyFilter(
    query: SelectQueryBuilder<TransactionOrmEntity>,
    filter: TransactionFilter,
  ): SelectQueryBuilder<TransactionOrmEntity> {
    if (filter.type) {
      if (filter.type === 'debt') {
        query.andWhere('t.isDebtRelated = true');
      } else {
        query.andWhere('t.type = :type', { type: filter.type }).andWhere('t.isDebtRelated = false');
        // Расход, который возвраты покрыли целиком, в расходы не входит. Отсев в SQL, а не после
        // выборки страницы: иначе страницы приходят неполными, а итог расходится с лентой.
        if (filter.type === 'expense') {
          query.andWhere(`t.amount > ${returnedSql('t')}`);
        }
      }
    }

    if (filter.accountId) {
      query.andWhere('t.accountId = :accountId', { accountId: filter.accountId });
    }

    if (filter.accountIds?.length) {
      // Входящий перевод лежит на счёте-источнике, поэтому смотрим и счёт-получатель.
      query.andWhere(
        `(t.accountId IN (:...accountIds)
          OR (t.type = 'transfer' AND t.toAccountId IN (:...accountIds)))`,
        { accountIds: filter.accountIds },
      );
    }

    if (filter.categoryId) {
      query.andWhere('t.categoryId = :categoryId', { categoryId: filter.categoryId });
    }

    if (filter.currency) {
      query.andWhere('(t.currency = :currency OR t.toCurrency = :currency)', {
        currency: filter.currency.trim().toUpperCase(),
      });
    }

    if (filter.categoryIds?.length) {
      query.andWhere('t.categoryId IN (:...categoryIds)', { categoryIds: filter.categoryIds });
    }

    if (filter.tags?.length) {
      query.andWhere('t.description ~* ANY(ARRAY[:...tagPatterns])', {
        tagPatterns: filter.tags.map(tagPattern),
      });
    }

    if (filter.startDate) {
      query.andWhere('t.date >= :periodStart', { periodStart: filter.startDate });
    }

    if (filter.endDate) {
      query.andWhere('t.date <= :periodEnd', { periodEnd: filter.endDate });
    }

    if (filter.asOf) {
      query.andWhere(`${TRUNCATED_CREATED_AT} <= :asOf`, { asOf: filter.asOf });
    }

    if (filter.search) {
      query.andWhere('t.description ILIKE :search', { search: containsPattern(filter.search) });
    }

    if (filter.debtId) {
      // Переплата расчёта лежит без `debt_id`: её связь с долгом — только общий `settlement_id`.
      // `= ANY(ARRAY(...))`, а не `IN (...)`: подзапрос считается один раз, и обе ветки OR идут по индексам.
      query.andWhere(
        `(t.debtId = :debtId OR (t.debtId IS NULL AND t.settlementId = ANY(ARRAY(
          SELECT settlement_id FROM transactions WHERE debt_id = :debtId AND settlement_id IS NOT NULL
        ))))`,
        { debtId: filter.debtId },
      );
    }

    return query;
  }

  private mergeByDateDesc(
    a: TransactionOrmEntity[],
    b: TransactionOrmEntity[],
    limit: number,
  ): TransactionOrmEntity[] {
    return [...a, ...b]
      .sort((x, y) => {
        const dateCompare = new Date(y.date).getTime() - new Date(x.date).getTime();
        if (dateCompare !== 0) return dateCompare;
        // getTime() is ms precision, matching the ms-truncated SQL ordering
        const createdCompare = new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime();
        if (createdCompare !== 0) return createdCompare;
        // id DESC: canonical uuid hex strings compare the same as Postgres uuids
        return y.id < x.id ? -1 : y.id > x.id ? 1 : 0;
      })
      .slice(0, limit);
  }
}
