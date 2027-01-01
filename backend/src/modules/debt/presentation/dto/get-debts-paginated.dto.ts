import { IsString, IsNumber, IsOptional, IsIn, IsDateString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class GetDebtsPaginatedDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  pageSize?: number = 10;

  @IsOptional()
  @IsString()
  cursorPersonName?: string;

  @IsOptional()
  @IsIn(['given', 'taken'])
  cursorDebtType?: string;

  @IsOptional()
  @IsDateString()
  cursorCreatedAt?: string;

  @IsOptional()
  @IsIn(['active', 'closed'])
  status?: 'active' | 'closed';

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  personName?: string;
}
