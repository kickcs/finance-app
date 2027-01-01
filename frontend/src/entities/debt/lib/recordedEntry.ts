import { paymentTotal } from '@/entities/transaction/lib/paymentGroup';
import type { Debt, Transaction, TransactionInsert } from '@/shared/api/database.types';
import type { ToastOptions } from '@/shared/lib/composables/useToast';
import { operationDay } from '@/shared/lib/date';
import { formatCurrency, roundAmount } from '@/shared/lib/format/currency';
import { DEBT_DIRECTION_DISPLAY, maskDebtName } from '../model/types';

/** Записанное под одним ключом: операция, расход с участниками, Долг с операцией или без, Расчёт. */
export interface RecordedEntry {
  transaction: Transaction | null;
  debts: Debt[];
  /** Есть только у Расчёта; `transaction` тогда — его платёж, а `debts` — задетые долги. */
  settlement_id?: string | null;
}

type WantedDebt = Pick<Debt, 'debt_type' | 'person_name' | 'total_amount' | 'currency'> &
  Partial<Debt>;

/** То же, что `RecordedEntry`, но ещё не записанное. У выдачи хватает Долга: операция — его тень. */
export interface WantedEntry {
  transaction: Omit<TransactionInsert, 'user_id'> | null;
  debts: WantedDebt[];
  /** Чего в ответе сервера не будет: при повторе сравниваем с отправленным раньше. */
  unseen?: { name: string; value: string };
}

type PaymentPart = { account_id: string; amount: number } | null | undefined;

const TYPE_NAMES: Record<Transaction['type'], string> = {
  income: 'Доход',
  expense: 'Расход',
  transfer: 'Перевод',
  adjustment: 'Корректировка',
};

function operationFacts(tx: Omit<TransactionInsert, 'user_id'>, second: PaymentPart) {
  const toCurrency = tx.to_currency ?? tx.currency;
  return [
    tx.type,
    tx.account_id,
    roundAmount(tx.amount, tx.currency),
    tx.currency,
    operationDay(tx.date),
    // У начальной позиции категорию и описание задаёт сервер.
    tx.type !== 'adjustment' && [tx.category_id, (tx.description ?? '').trim()],
    second && [second.account_id, roundAmount(second.amount, tx.currency)],
    tx.type === 'transfer' && [
      tx.to_account_id,
      toCurrency,
      roundAmount(tx.to_amount ?? tx.amount, toCurrency),
    ],
  ];
}

const shareFacts = (debt: WantedDebt) => [
  debt.debt_type,
  debt.person_name?.trim(),
  roundAmount(debt.total_amount, debt.currency),
];

const debtFacts = (debt: WantedDebt) => [
  ...shareFacts(debt),
  debt.currency,
  debt.account_id || null,
  operationDay(debt.created_at!),
  debt.fee_amount ?? 0,
  (debt.description ?? '').trim(),
  debt.is_private ?? false,
  debt.next_payment_date?.slice(0, 10) ?? null,
  !!debt.transaction_id,
];

/** Всё, что в записи заметит пользователь: правка любого из этих полей — уже другая запись. */
function facts(tx: WantedEntry['transaction'], second: PaymentPart, debts: WantedDebt[]): string {
  const isIssue = debts.some((debt) => debt.transaction_id);
  const operation = tx && !isIssue ? operationFacts(tx, second) : null;
  const people = debts.map((debt) =>
    JSON.stringify(operation ? shareFacts(debt) : debtFacts(debt)),
  );
  return JSON.stringify([operation ?? null, people.sort()]);
}

export function isSameEntry({ transaction, debts }: RecordedEntry, wanted: WantedEntry): boolean {
  return (
    facts(transaction, transaction?.payment_sibling, debts) ===
    facts(wanted.transaction, wanted.transaction?.second_part, wanted.debts)
  );
}

function settlementText({ transaction, debts }: RecordedEntry): string {
  const people = [...new Set(debts.map(maskDebtName))].join(', ');
  // По нескольким долгам сервер называет лишь один из платежей — сумма вышла бы неполной.
  const isSumKnown = transaction && debts.length === 1 && !debts[0].is_private;
  return isSumKnown
    ? `Платёж ${formatCurrency(transaction.amount, transaction.currency)}: ${people}`
    : `Расчёт: ${people}`;
}

/**
 * Записано не то, что сейчас в форме: называем записанное и где его исправить. `inDoubt` — что могло
 * остаться от прежней попытки, хотя остальное совпало.
 */
export function alreadyRecordedToast(entry: RecordedEntry, inDoubt?: string): ToastOptions {
  const { transaction, debts, settlement_id } = entry;
  const base = { title: 'Уже записано', variant: 'warning' as const };
  if (settlement_id) {
    return { ...base, description: `${settlementText(entry)}. Изменить можно в «Долгах»` };
  }
  // У начальной позиции это поле — знак корректировки, а не связь с долгом.
  const isDebtSide = transaction?.is_debt_related && transaction.type !== 'adjustment';
  const own = isDebtSide ? null : transaction;
  const names = debts.map(maskDebtName).join(', ');
  const what = own
    ? `${TYPE_NAMES[own.type]} ${formatCurrency(paymentTotal(own), own.currency)}` +
      (names && `, вам должны: ${names}`)
    : debts
        .map(
          (debt) =>
            `${DEBT_DIRECTION_DISPLAY[debt.debt_type]} ` +
            `${formatCurrency(debt.total_amount, debt.currency)}: ${maskDebtName(debt)}`,
        )
        .join(', ');
  const action = inDoubt ? `${inDoubt} могла остаться прежней, проверьте` : 'Изменить можно';
  return { ...base, description: `${what}. ${action} в ${own ? '«Истории»' : '«Долгах»'}` };
}
