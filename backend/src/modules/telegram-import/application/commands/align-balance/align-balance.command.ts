export class AlignBalanceCommand {
  constructor(
    public readonly userId: string,
    public readonly cardMask: string,
    /** Ключ повтора: он же id корректировки. */
    public readonly id: string,
    /** Разница, которую видел пользователь. */
    public readonly difference: number,
  ) {}
}
