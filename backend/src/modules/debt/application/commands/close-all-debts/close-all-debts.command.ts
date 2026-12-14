export class CloseAllDebtsCommand {
  constructor(
    public readonly userId: string,
    public readonly debtIds: string[],
    /** Счёт, на который идут платежи (и переплата). */
    public readonly accountId: string,
    public readonly date: Date,
    /** Сколько внести; без суммы платится весь остаток после зачёта. */
    public readonly paymentAmount?: number,
    /** Недоплаченные долги прощаются и закрываются. */
    public readonly forgiveRemainder: boolean = false,
    /** Куда отнести переплату — обязательна, если сумма больше остатка. */
    public readonly excessCategoryId?: string,
    /** Долги гасятся работой, а не деньгами — как `settleWithWork` одного платежа. */
    public readonly settleWithWork: boolean = false,
    /** Что именно отработано — попадает в описание каждой отметки. */
    public readonly workNote?: string,
    /** Категория работы: с ней каждая доля пишется парой «трата + возврат». */
    public readonly workCategoryId?: string,
  ) {}
}
