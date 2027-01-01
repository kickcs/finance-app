import {
  IsDateString,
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

export class CreateOpeningPositionDto {
  /** Ключ повтора: повтор с ним отвечает записанной операцией. */
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsUUID()
  accountId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  currency: string;

  @IsNumber()
  @IsPositive({ message: 'Amount must be positive' })
  @Max(1_000_000_000_000)
  amount: number;

  /** Сколько заплачено в USD; без него позиция оценивается по курсу на день ввода. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000_000_000)
  usdValue?: number;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  description?: string;
}
