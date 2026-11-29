import { IsString, MaxLength, MinLength } from 'class-validator';
import { CURRENCY_CODE_MAX_LENGTH } from '../../../../shared/domain/value-objects';

export class OffsetDebtsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  personName: string;

  @IsString()
  @MinLength(3)
  @MaxLength(CURRENCY_CODE_MAX_LENGTH)
  currency: string;
}
