import { IsNumber, Max, Min, ValidateIf } from 'class-validator';

export class HideDivergenceDto {
  /** Разница, которую видел пользователь; `null` — вернуть скрытое. */
  @ValidateIf((dto: HideDivergenceDto) => dto.difference !== null)
  @IsNumber()
  @Min(-1_000_000_000_000)
  @Max(1_000_000_000_000)
  difference: number | null;
}
