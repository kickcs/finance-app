import { IsNumber, IsUUID, Max, Min } from 'class-validator';

export class AlignBalanceDto {
  /** Ключ повтора: он же id корректировки. */
  @IsUUID()
  id: string;

  /** Разница, которую видел пользователь. */
  @IsNumber()
  @Min(-1_000_000_000_000)
  @Max(1_000_000_000_000)
  difference: number;
}
