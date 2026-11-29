import {
  IsString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsIn,
  IsUUID,
  IsDateString,
  IsBoolean,
  Min,
  Max,
  MaxLength,
} from 'class-validator';
import { CURRENCY_CODE_MAX_LENGTH } from '../../../../shared/domain/value-objects';

export class CreateDebtDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  totalAmount: number;

  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  remainingAmount: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  monthlyPayment?: number;

  @IsOptional()
  @IsDateString()
  nextPaymentDate?: string;

  @IsIn(['given', 'taken'])
  debtType: 'given' | 'taken';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  personName?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  currency?: string;

  @IsOptional()
  @IsUUID()
  transactionId?: string;

  @IsOptional()
  @IsUUID()
  sourceTransactionId?: string;

  @IsOptional()
  @IsDateString()
  createdAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  /** Комиссия за перевод при выдаче долга — на сумму долга не влияет. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  feeAmount?: number;
}
