import type { WorkOff } from '../../settlement';

export interface CloseAllDebtsInput {
  /** Ключ повтора: становится id Расчёта. */
  id?: string;
  debtIds: string[];
  /** Счёт, на который идут платежи (и переплата). */
  accountId: string;
  date: Date;
  /** Сколько внести; без суммы платится весь остаток после зачёта. */
  paymentAmount?: number;
  /** Недоплаченные долги прощаются и закрываются. */
  forgiveRemainder: boolean;
  /** Куда отнести переплату — обязательна, если сумма больше остатка. */
  excessCategoryId?: string;
  /** Долги гасятся работой, а не деньгами — общая заметка и категория на каждую отметку. */
  work?: WorkOff;
}

export class CloseAllDebtsCommand {
  constructor(
    public readonly userId: string,
    public readonly input: CloseAllDebtsInput,
  ) {}
}
