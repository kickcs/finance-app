import { IsString, IsNumber, MaxLength, MinLength } from 'class-validator';
import { CURRENCY_CODE_MAX_LENGTH } from '../../../../shared/domain/value-objects';

export class ConvertAmountDto {
  @IsNumber()
  amount: number;

  @IsString()
  @MinLength(3)
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  fromCurrency: string;

  @IsString()
  @MinLength(3)
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  toCurrency: string;
}
