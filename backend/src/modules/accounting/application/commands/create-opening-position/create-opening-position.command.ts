export class CreateOpeningPositionCommand {
  constructor(
    public readonly userId: string,
    public readonly accountId: string,
    public readonly amount: number,
    public readonly currency: string,
    public readonly usdValue: number | null,
    public readonly date: Date,
    public readonly description?: string,
    /** Ключ повтора: становится id операции. */
    public readonly id?: string,
  ) {}
}
