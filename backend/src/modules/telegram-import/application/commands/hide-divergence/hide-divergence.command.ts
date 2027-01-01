export class HideDivergenceCommand {
  constructor(
    public readonly userId: string,
    public readonly cardMask: string,
    /** `null` — вернуть скрытое. */
    public readonly difference: number | null,
  ) {}
}
