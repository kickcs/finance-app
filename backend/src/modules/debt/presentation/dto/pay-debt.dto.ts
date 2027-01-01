import {
  IsNumber,
  IsUUID,
  IsBoolean,
  IsOptional,
  IsDateString,
  IsString,
  Min,
  Max,
} from 'class-validator';
import { IsSettleWithWork, IsWorkCategoryId, IsWorkNote } from './work-off.validators';

export class PayDebtDto {
  /** Ключ повтора: становится id Расчёта. */
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  amount!: number;

  @IsUUID()
  accountId!: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsBoolean()
  forgiveRemainder?: boolean;

  /** Категории долгов строковые (`debt_return_to_me`), поэтому не UUID. */
  @IsOptional()
  @IsString()
  excessCategoryId?: string;

  @IsSettleWithWork()
  settleWithWork?: boolean;

  @IsWorkNote()
  workNote?: string;

  @IsWorkCategoryId()
  workCategoryId?: string;
}
