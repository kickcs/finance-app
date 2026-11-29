/** Предел исходящих запросов: одновременно и за скользящее окно. Сверх предела запрос не делается. */
export class OutboundGate {
  private active = 0;
  private readonly startedAt: number[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxPerWindow: number,
    private readonly windowMs: number,
  ) {}

  /** Функция освобождения места или `null`, если предел исчерпан. */
  tryAcquire(): (() => void) | null {
    const now = Date.now();
    while (this.startedAt.length > 0 && this.startedAt[0] <= now - this.windowMs) {
      this.startedAt.shift();
    }
    if (this.active >= this.maxConcurrent || this.startedAt.length >= this.maxPerWindow) {
      return null;
    }

    this.active++;
    this.startedAt.push(now);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
    };
  }
}
