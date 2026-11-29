import { IsString, Matches, MaxLength } from 'class-validator';
import { CATALOG_ID_PATTERN } from '../../domain/crypto-key';

export class SearchCryptoCatalogDto {
  @IsString()
  @MaxLength(100)
  q: string;
}

export class AddCryptoCurrencyDto {
  @IsString()
  @Matches(CATALOG_ID_PATTERN, { message: 'Некорректный id криптовалюты' })
  id: string;
}
