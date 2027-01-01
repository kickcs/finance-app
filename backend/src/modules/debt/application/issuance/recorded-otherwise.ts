import type { Debt } from '../../domain/aggregates/debt';

/** Под id клиента другая запись. Ответ собирает сервис: операцию он читает уже вне транзакции БД. */
export class RecordedOtherwise extends Error {
  constructor(
    readonly transactionId: string | null,
    readonly debts: Debt[],
  ) {
    super('ALREADY_RECORDED');
  }
}
