import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CURRENCY_CODE_MAX_LENGTH } from '../../../../shared/domain/value-objects';

export const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class IssueDebtDto {
  @IsUUID()
  id: string;

  /** Нет поля или `null` — выдача без операции. */
  @IsOptional()
  @IsUUID()
  transactionId?: string | null;

  @IsIn(['given', 'taken'])
  debtType: 'given' | 'taken';

  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  personName: string;

  @IsNumber()
  @IsPositive()
  @Max(1_000_000_000_000)
  amount: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  currency: string;

  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @IsDateString()
  date: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @IsOptional()
  @IsDateString()
  nextPaymentDate?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  feeAmount?: number | null;
}
