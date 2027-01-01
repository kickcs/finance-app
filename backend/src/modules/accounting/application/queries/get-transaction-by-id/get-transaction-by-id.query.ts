import type { EntityManager } from 'typeorm';

export class GetTransactionByIdQuery {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    /** Чтение внутри открытой транзакции БД. */
    public readonly manager?: EntityManager,
  ) {}
}
